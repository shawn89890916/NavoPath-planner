-- Multi-workspace management, unified space read/write RPCs,
-- MCP token workspace scoping, and cloud change set workspace scoping.

-- 1. Normalize default icon key for new workspaces (legacy emoji values remain valid).
alter table public.navopath_workspaces alter column icon set default 'folder';

-- 2. Delete a custom workspace safely:
--    - forbids deleting default workspace (null)
--    - explicitly revokes MCP tokens bound exclusively to this workspace (never falls back to default)
--    - removes connector rows referencing this workspace (their FKs lack ON DELETE CASCADE)
--    - deletes the workspace row (cascading agent runs and cloud change sets)
create or replace function public.delete_navopath_workspace(target_workspace_id uuid)
returns table(deleted_id uuid, revoked_token_count integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  revoked_count integer := 0;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if target_workspace_id is null then
    raise exception 'Default workspace cannot be deleted';
  end if;

  perform 1
  from public.navopath_workspaces w
  where w.id = target_workspace_id and w.user_id = current_user_id
  for update;
  if not found then
    raise exception 'Workspace not found';
  end if;

  -- Revoke only currently active workspace-bound tokens so revoked_token_count
  -- accurately reflects tokens newly invalidated by deleting this workspace.
  update public.navopath_mcp_tokens
  set revoked_at = now(),
      workspace_id = null
  where user_id = current_user_id
    and workspace_id = target_workspace_id
    and revoked_at is null;
  get diagnostics revoked_count = row_count;

  -- Detach already-revoked historical tokens so their audit rows survive deletion.
  update public.navopath_mcp_tokens
  set workspace_id = null
  where user_id = current_user_id
    and workspace_id = target_workspace_id
    and revoked_at is not null;

  -- Clean up connector state rows bound to this workspace before deleting it.
  delete from navopath_connect.states
  where uid = current_user_id and workspace_id = target_workspace_id;
  delete from navopath_connect.todoist_outbound_attempts
  where uid = current_user_id and workspace_id = target_workspace_id;
  delete from navopath_connect.imports
  where uid = current_user_id and workspace_id = target_workspace_id;
  delete from navopath_connect.links
  where uid = current_user_id and workspace_id = target_workspace_id;

  delete from public.navopath_workspaces
  where id = target_workspace_id and user_id = current_user_id;

  deleted_id := target_workspace_id;
  revoked_token_count := revoked_count;
  return next;
end;
$$;

revoke all on function public.delete_navopath_workspace(uuid) from public, anon;
grant execute on function public.delete_navopath_workspace(uuid) to authenticated;

-- 3. Default workspace metadata & unified listing RPCs.
create or replace function public.list_user_workspaces()
returns table(
  id uuid,
  title text,
  icon text,
  is_default boolean,
  revision bigint,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;

  return query
  select
    null::uuid as id,
    coalesce(nullif(btrim(p.settings->'defaultWorkspaceMeta'->>'title'), ''), '') as title,
    coalesce(nullif(btrim(p.settings->'defaultWorkspaceMeta'->>'icon'), ''), 'home') as icon,
    true as is_default,
    p.revision,
    p.created_at,
    p.updated_at
  from public.dayflow_profiles p
  where p.user_id = current_user_id
  union all
  select
    null::uuid as id,
    ''::text as title,
    'home'::text as icon,
    true as is_default,
    0::bigint as revision,
    now() as created_at,
    now() as updated_at
  where not exists (
    select 1 from public.dayflow_profiles p where p.user_id = current_user_id
  )
  union all
  select
    w.id,
    w.title,
    w.icon,
    false as is_default,
    w.revision,
    w.created_at,
    w.updated_at
  from public.navopath_workspaces w
  where w.user_id = current_user_id
  order by is_default desc, created_at asc;
end;
$$;

revoke all on function public.list_user_workspaces() from public, anon;
grant execute on function public.list_user_workspaces() to authenticated;

create or replace function public.list_user_workspaces_as_service(target_user_id uuid)
returns table(
  id uuid,
  title text,
  icon text,
  is_default boolean,
  revision bigint,
  created_at timestamptz,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'Service role required';
  end if;

  return query
  select
    null::uuid as id,
    coalesce(nullif(btrim(p.settings->'defaultWorkspaceMeta'->>'title'), ''), '') as title,
    coalesce(nullif(btrim(p.settings->'defaultWorkspaceMeta'->>'icon'), ''), 'home') as icon,
    true as is_default,
    p.revision,
    p.created_at,
    p.updated_at
  from public.dayflow_profiles p
  where p.user_id = target_user_id
  union all
  select
    null::uuid as id,
    ''::text as title,
    'home'::text as icon,
    true as is_default,
    0::bigint as revision,
    now() as created_at,
    now() as updated_at
  where not exists (
    select 1 from public.dayflow_profiles p where p.user_id = target_user_id
  )
  union all
  select
    w.id,
    w.title,
    w.icon,
    false as is_default,
    w.revision,
    w.created_at,
    w.updated_at
  from public.navopath_workspaces w
  where w.user_id = target_user_id
  order by is_default desc, created_at asc;
end;
$$;

revoke all on function public.list_user_workspaces_as_service(uuid) from public, anon, authenticated;
grant execute on function public.list_user_workspaces_as_service(uuid) to service_role;

create or replace function public.update_default_workspace_meta(next_title text, next_icon text)
returns table(revision bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  clean_title text := btrim(coalesce(next_title, ''));
  clean_icon text := btrim(coalesce(next_icon, ''));
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if char_length(clean_title) > 64 then
    raise exception 'Workspace title must be 64 characters or fewer';
  end if;
  if char_length(clean_icon) not between 1 and 20 then
    raise exception 'Workspace icon is invalid';
  end if;

  return query
  update public.dayflow_profiles p
  set settings = jsonb_set(
        coalesce(p.settings, '{}'::jsonb),
        '{defaultWorkspaceMeta}',
        jsonb_build_object('title', clean_title, 'icon', clean_icon),
        true
      ),
      revision = p.revision + 1,
      updated_at = now()
  where p.user_id = current_user_id
  returning p.revision;

  if not found then
    raise exception 'Default workspace not found';
  end if;
end;
$$;

revoke all on function public.update_default_workspace_meta(text, text) from public, anon;
grant execute on function public.update_default_workspace_meta(text, text) to authenticated;

-- 4. Unified authenticated & service-role space read/write RPCs with CAS and size checks.
create or replace function public.save_navopath_workspace_ack(
  target_workspace_id uuid,
  expected_revision bigint,
  next_data jsonb,
  next_settings jsonb
)
returns table(revision bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if jsonb_typeof(next_data) <> 'object' or jsonb_typeof(next_settings) <> 'object' then
    raise exception 'Workspace payload must be JSON objects';
  end if;
  if pg_column_size(next_data) > 6000000 or pg_column_size(next_settings) > 500000 then
    raise exception 'Profile payload is too large';
  end if;

  if target_workspace_id is null then
    return query
    update public.dayflow_profiles p
    set data = next_data,
        settings = next_settings,
        revision = p.revision + 1,
        updated_at = now()
    where p.user_id = current_user_id
      and p.revision = expected_revision
    returning p.revision;
  else
    -- navopath_workspace_revision trigger increments revision and sets updated_at.
    return query
    update public.navopath_workspaces w
    set data = next_data,
        settings = next_settings
    where w.user_id = current_user_id
      and w.id = target_workspace_id
      and w.revision = expected_revision
    returning w.revision;
  end if;

  if not found then
    raise exception 'PROFILE_REVISION_CONFLICT' using errcode = 'PT409';
  end if;
end;
$$;

revoke all on function public.save_navopath_workspace_ack(uuid, bigint, jsonb, jsonb) from public, anon;
grant execute on function public.save_navopath_workspace_ack(uuid, bigint, jsonb, jsonb) to authenticated;

create or replace function public.read_navopath_space_as_service(
  target_user_id uuid,
  target_workspace_id uuid default null
)
returns table(
  workspace_id uuid,
  title text,
  icon text,
  is_default boolean,
  data jsonb,
  settings jsonb,
  revision bigint,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'Service role required';
  end if;

  if target_workspace_id is null then
    return query
    select
      null::uuid as workspace_id,
      coalesce(nullif(btrim(p.settings->'defaultWorkspaceMeta'->>'title'), ''), '') as title,
      coalesce(nullif(btrim(p.settings->'defaultWorkspaceMeta'->>'icon'), ''), 'home') as icon,
      true as is_default,
      p.data,
      p.settings,
      p.revision,
      p.updated_at
    from public.dayflow_profiles p
    where p.user_id = target_user_id
    limit 1;
  else
    return query
    select
      w.id as workspace_id,
      w.title,
      w.icon,
      false as is_default,
      w.data,
      w.settings,
      w.revision,
      w.updated_at
    from public.navopath_workspaces w
    where w.user_id = target_user_id
      and w.id = target_workspace_id
    limit 1;
  end if;
end;
$$;

revoke all on function public.read_navopath_space_as_service(uuid, uuid) from public, anon, authenticated;
grant execute on function public.read_navopath_space_as_service(uuid, uuid) to service_role;

create or replace function public.save_navopath_space_as_service_ack(
  target_user_id uuid,
  target_workspace_id uuid,
  expected_revision bigint,
  next_data jsonb,
  next_settings jsonb
)
returns table(revision bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if jsonb_typeof(next_data) <> 'object' or jsonb_typeof(next_settings) <> 'object' then
    raise exception 'Workspace payload must be JSON objects';
  end if;
  if pg_column_size(next_data) > 6000000 or pg_column_size(next_settings) > 500000 then
    raise exception 'Profile payload is too large';
  end if;

  if target_workspace_id is null then
    return query
    update public.dayflow_profiles p
    set data = next_data,
        settings = next_settings,
        revision = p.revision + 1,
        updated_at = now()
    where p.user_id = target_user_id
      and p.revision = expected_revision
    returning p.revision;
  else
    -- navopath_workspace_revision trigger increments revision and sets updated_at.
    return query
    update public.navopath_workspaces w
    set data = next_data,
        settings = next_settings
    where w.user_id = target_user_id
      and w.id = target_workspace_id
      and w.revision = expected_revision
    returning w.revision;
  end if;

  if not found then
    raise exception 'PROFILE_REVISION_CONFLICT' using errcode = 'PT409';
  end if;
end;
$$;

revoke all on function public.save_navopath_space_as_service_ack(uuid, uuid, bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_navopath_space_as_service_ack(uuid, uuid, bigint, jsonb, jsonb) to service_role;

-- 5. MCP personal tokens workspace scoping.
alter table public.navopath_mcp_tokens
  add column if not exists scope_mode text not null default 'all'
    check (scope_mode in ('all', 'default', 'workspace'));

alter table public.navopath_mcp_tokens
  add column if not exists workspace_id uuid
    references public.navopath_workspaces(id) on delete cascade;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'navopath_mcp_tokens_scope_consistency'
      and conrelid = 'public.navopath_mcp_tokens'::regclass
  ) then
    alter table public.navopath_mcp_tokens
      add constraint navopath_mcp_tokens_scope_consistency
      check (
        (scope_mode = 'workspace' and (workspace_id is not null or revoked_at is not null))
        or (scope_mode in ('all', 'default') and workspace_id is null)
      );
  end if;
end $$;

create index if not exists navopath_mcp_tokens_owner_workspace_idx
  on public.navopath_mcp_tokens(user_id, workspace_id)
  where revoked_at is null;

drop function if exists public.create_mcp_token(text, text, text);
drop function if exists public.list_mcp_tokens();

create or replace function public.create_mcp_token(
  token_name text,
  token_digest text,
  token_label_prefix text,
  token_scope_mode text default 'all',
  token_workspace_id uuid default null
)
returns table(
  id uuid,
  name text,
  token_prefix text,
  scope_mode text,
  workspace_id uuid,
  workspace_title text,
  created_at timestamptz,
  last_used_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := (select auth.uid());
  normalized_scope text := coalesce(nullif(btrim(token_scope_mode), ''), 'all');
  target_ws uuid := case when normalized_scope = 'workspace' then token_workspace_id else null end;
  ws_title text := null;
begin
  if current_user_id is null then
    raise exception 'Authentication required';
  end if;
  if normalized_scope not in ('all', 'default', 'workspace') then
    raise exception 'Invalid MCP token scope mode';
  end if;
  if normalized_scope = 'workspace' then
    if target_ws is null then
      raise exception 'Workspace ID is required for workspace-scoped token';
    end if;
    select w.title into ws_title
    from public.navopath_workspaces w
    where w.id = target_ws and w.user_id = current_user_id;
    if not found then
      raise exception 'Workspace not found';
    end if;
  end if;

  return query
  insert into public.navopath_mcp_tokens(
    user_id, name, token_hash, token_prefix, scope_mode, workspace_id
  )
  values (
    current_user_id,
    btrim(token_name),
    lower(token_digest),
    token_label_prefix,
    normalized_scope,
    target_ws
  )
  returning
    navopath_mcp_tokens.id,
    navopath_mcp_tokens.name,
    navopath_mcp_tokens.token_prefix,
    navopath_mcp_tokens.scope_mode,
    navopath_mcp_tokens.workspace_id,
    ws_title as workspace_title,
    navopath_mcp_tokens.created_at,
    navopath_mcp_tokens.last_used_at;
end;
$$;

create or replace function public.list_mcp_tokens()
returns table(
  id uuid,
  name text,
  token_prefix text,
  scope_mode text,
  workspace_id uuid,
  workspace_title text,
  created_at timestamptz,
  last_used_at timestamptz
)
language sql
security definer
set search_path = ''
as $$
  select
    t.id,
    t.name,
    t.token_prefix,
    t.scope_mode,
    t.workspace_id,
    w.title as workspace_title,
    t.created_at,
    t.last_used_at
  from public.navopath_mcp_tokens t
  left join public.navopath_workspaces w
    on w.id = t.workspace_id and w.user_id = t.user_id
  where t.user_id = (select auth.uid())
    and t.revoked_at is null
  order by t.created_at desc;
$$;

revoke all on function public.create_mcp_token(text, text, text, text, uuid) from public, anon;
revoke all on function public.list_mcp_tokens() from public, anon;
grant execute on function public.create_mcp_token(text, text, text, text, uuid) to authenticated;
grant execute on function public.list_mcp_tokens() to authenticated;

-- 6. Cloud change sets workspace scoping.
alter table public.navopath_cloud_change_sets
  add column if not exists workspace_id uuid
    references public.navopath_workspaces(id) on delete cascade;

create index if not exists navopath_cloud_change_sets_user_space_cursor_idx
  on public.navopath_cloud_change_sets(user_id, workspace_id, change_cursor desc);

drop function if exists public.apply_navopath_cloud_change_set(uuid, bigint, jsonb, text, text, text, text, jsonb, jsonb, timestamptz);
drop function if exists public.record_navopath_pending_change_set(uuid, bigint, text, text, text, text, jsonb);
drop function if exists public.undo_navopath_cloud_change_set(uuid, uuid, bigint, jsonb);
drop function if exists public.confirm_navopath_cloud_change_set(uuid, uuid, bigint, jsonb, jsonb, jsonb, timestamptz);

create or replace function public.apply_navopath_cloud_change_set(
  target_user_id uuid,
  expected_revision bigint,
  next_data jsonb,
  next_idempotency_key text,
  next_source text,
  next_summary text,
  next_reason text,
  next_changes jsonb,
  next_inverse_operations jsonb,
  next_undo_expires_at timestamptz,
  target_workspace_id uuid default null
)
returns table(change_set_id uuid, change_cursor bigint, status text, revision bigint, duplicate boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.navopath_cloud_change_sets%rowtype;
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if next_source not in ('cloud_assistant', 'mcp', 'workspace_event', 'manual') then
    raise exception 'Invalid change source';
  end if;
  if pg_column_size(next_data) > 6000000 then
    raise exception 'Profile payload is too large';
  end if;

  select * into existing from public.navopath_cloud_change_sets
  where user_id = target_user_id and idempotency_key = next_idempotency_key;
  if found then
    if existing.workspace_id is distinct from target_workspace_id then
      raise exception 'IDEMPOTENCY_KEY_WORKSPACE_MISMATCH';
    end if;
    change_set_id := existing.id;
    change_cursor := existing.change_cursor;
    status := existing.status;
    revision := existing.applied_revision;
    duplicate := true;
    return next;
    return;
  end if;

  if target_workspace_id is null then
    update public.dayflow_profiles
    set data = next_data,
        revision = dayflow_profiles.revision + 1,
        updated_at = now()
    where user_id = target_user_id and dayflow_profiles.revision = expected_revision
    returning dayflow_profiles.revision into revision;
  else
    -- navopath_workspace_revision trigger increments revision and sets updated_at.
    update public.navopath_workspaces w
    set data = next_data
    where w.user_id = target_user_id and w.id = target_workspace_id and w.revision = expected_revision
    returning w.revision into revision;
  end if;
  if not found then
    raise exception 'PROFILE_REVISION_CONFLICT';
  end if;

  insert into public.navopath_cloud_change_sets(
    user_id, workspace_id, idempotency_key, source, status, summary, reason, changes,
    inverse_operations, base_revision, applied_revision, undo_expires_at
  ) values (
    target_user_id, target_workspace_id, next_idempotency_key, next_source, 'applied', left(next_summary, 2000),
    left(next_reason, 2000), coalesce(next_changes, '[]'::jsonb),
    coalesce(next_inverse_operations, '[]'::jsonb), expected_revision, revision, next_undo_expires_at
  ) returning id, navopath_cloud_change_sets.change_cursor
  into change_set_id, change_cursor;
  status := 'applied';
  duplicate := false;
  return next;
end;
$$;

create or replace function public.record_navopath_pending_change_set(
  target_user_id uuid,
  expected_revision bigint,
  next_idempotency_key text,
  next_source text,
  next_summary text,
  next_reason text,
  next_changes jsonb,
  target_workspace_id uuid default null
)
returns table(change_set_id uuid, change_cursor bigint, status text, duplicate boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  existing public.navopath_cloud_change_sets%rowtype;
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'Service role required';
  end if;

  select * into existing from public.navopath_cloud_change_sets
  where user_id = target_user_id and idempotency_key = next_idempotency_key;
  if found then
    if existing.workspace_id is distinct from target_workspace_id then
      raise exception 'IDEMPOTENCY_KEY_WORKSPACE_MISMATCH';
    end if;
    change_set_id := existing.id;
    change_cursor := existing.change_cursor;
    status := existing.status;
    duplicate := true;
    return next;
    return;
  end if;

  insert into public.navopath_cloud_change_sets(
    user_id, workspace_id, idempotency_key, source, status, summary, reason, changes, base_revision
  ) values (
    target_user_id, target_workspace_id, next_idempotency_key, next_source, 'pending_confirmation',
    left(next_summary, 2000), left(next_reason, 2000), coalesce(next_changes, '[]'::jsonb), expected_revision
  ) returning id, navopath_cloud_change_sets.change_cursor into change_set_id, change_cursor;
  status := 'pending_confirmation';
  duplicate := false;
  return next;
end;
$$;

create or replace function public.undo_navopath_cloud_change_set(
  target_user_id uuid,
  target_change_set_id uuid,
  expected_revision bigint,
  next_data jsonb,
  target_workspace_id uuid default null
)
returns table(change_set_id uuid, status text, revision bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_change public.navopath_cloud_change_sets%rowtype;
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'Service role required';
  end if;

  select * into target_change from public.navopath_cloud_change_sets
  where id = target_change_set_id and user_id = target_user_id
  for update;
  if not found then raise exception 'Change set not found'; end if;
  if target_change.workspace_id is distinct from target_workspace_id then
    raise exception 'WORKSPACE_SCOPE_FORBIDDEN';
  end if;
  if target_change.status <> 'applied' then raise exception 'Change set is not undoable'; end if;
  if target_change.undo_expires_at is null or target_change.undo_expires_at < now() then raise exception 'Undo window expired'; end if;
  if target_change.applied_revision <> expected_revision then raise exception 'Later workspace changes prevent undo'; end if;

  if target_workspace_id is null then
    update public.dayflow_profiles
    set data = next_data,
        revision = dayflow_profiles.revision + 1,
        updated_at = now()
    where user_id = target_user_id and dayflow_profiles.revision = expected_revision
    returning dayflow_profiles.revision into revision;
  else
    -- navopath_workspace_revision trigger increments revision and sets updated_at.
    update public.navopath_workspaces w
    set data = next_data
    where w.user_id = target_user_id and w.id = target_workspace_id and w.revision = expected_revision
    returning w.revision into revision;
  end if;
  if not found then raise exception 'PROFILE_REVISION_CONFLICT'; end if;

  update public.navopath_cloud_change_sets
  set status = 'undone', undone_at = now()
  where id = target_change_set_id;
  change_set_id := target_change_set_id;
  status := 'undone';
  return next;
end;
$$;

create or replace function public.confirm_navopath_cloud_change_set(
  target_user_id uuid,
  target_change_set_id uuid,
  expected_revision bigint,
  next_data jsonb,
  next_changes jsonb,
  next_inverse_operations jsonb,
  next_undo_expires_at timestamptz,
  target_workspace_id uuid default null
)
returns table(change_set_id uuid, status text, revision bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_change public.navopath_cloud_change_sets%rowtype;
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'Service role required';
  end if;

  select * into target_change from public.navopath_cloud_change_sets
  where id = target_change_set_id and user_id = target_user_id
  for update;
  if not found or target_change.status <> 'pending_confirmation' then
    raise exception 'Pending change set not found';
  end if;
  if target_change.workspace_id is distinct from target_workspace_id then
    raise exception 'WORKSPACE_SCOPE_FORBIDDEN';
  end if;
  if target_change.base_revision <> expected_revision then
    raise exception 'PROFILE_REVISION_CONFLICT';
  end if;

  if target_workspace_id is null then
    update public.dayflow_profiles
    set data = next_data,
        revision = dayflow_profiles.revision + 1,
        updated_at = now()
    where user_id = target_user_id and dayflow_profiles.revision = expected_revision
    returning dayflow_profiles.revision into revision;
  else
    -- navopath_workspace_revision trigger increments revision and sets updated_at.
    update public.navopath_workspaces w
    set data = next_data
    where w.user_id = target_user_id and w.id = target_workspace_id and w.revision = expected_revision
    returning w.revision into revision;
  end if;
  if not found then raise exception 'PROFILE_REVISION_CONFLICT'; end if;

  update public.navopath_cloud_change_sets
  set status = 'applied',
      changes = coalesce(next_changes, '[]'::jsonb),
      inverse_operations = coalesce(next_inverse_operations, '[]'::jsonb),
      applied_revision = revision,
      undo_expires_at = next_undo_expires_at
  where id = target_change_set_id;
  change_set_id := target_change_set_id;
  status := 'applied';
  return next;
end;
$$;

revoke all on function public.apply_navopath_cloud_change_set(uuid, bigint, jsonb, text, text, text, text, jsonb, jsonb, timestamptz, uuid) from public, anon, authenticated;
revoke all on function public.record_navopath_pending_change_set(uuid, bigint, text, text, text, text, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.undo_navopath_cloud_change_set(uuid, uuid, bigint, jsonb, uuid) from public, anon, authenticated;
revoke all on function public.confirm_navopath_cloud_change_set(uuid, uuid, bigint, jsonb, jsonb, jsonb, timestamptz, uuid) from public, anon, authenticated;

grant execute on function public.apply_navopath_cloud_change_set(uuid, bigint, jsonb, text, text, text, text, jsonb, jsonb, timestamptz, uuid) to service_role;
grant execute on function public.record_navopath_pending_change_set(uuid, bigint, text, text, text, text, jsonb, uuid) to service_role;
grant execute on function public.undo_navopath_cloud_change_set(uuid, uuid, bigint, jsonb, uuid) to service_role;
grant execute on function public.confirm_navopath_cloud_change_set(uuid, uuid, bigint, jsonb, jsonb, jsonb, timestamptz, uuid) to service_role;

notify pgrst, 'reload schema';
