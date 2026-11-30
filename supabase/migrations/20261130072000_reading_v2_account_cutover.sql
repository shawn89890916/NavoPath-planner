create schema navopath_private;
revoke all on schema navopath_private from public, anon, authenticated;

-- A private row authorizes this account to cut over. A non-null operation ID records completion.
create table navopath_private.reading_cutover (
  user_id uuid primary key references auth.users(id) on delete cascade,
  operation_id uuid,
  rollback_operation_id uuid,
  original_v1 jsonb,
  installation text not null default 'uninstalled' check (installation in ('uninstalled', 'disabled', 'enabled')),
  installation_revision bigint not null default 0,
  installation_operation_id uuid,
  installed_package jsonb,
  previous_package jsonb
);
revoke all on navopath_private.reading_cutover from public, anon, authenticated;

create function navopath_private.lock_reading(user_id uuid)
returns void language sql set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('navopath:reading:' || user_id::text, 0));
$$;
revoke all on function navopath_private.lock_reading(uuid) from public;

create function navopath_private.guard_reading_value()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_user uuid;
  protocol integer;
  old_protocol integer;
  switched boolean;
begin
  if tg_op <> 'INSERT' then
    old_protocol := case
      when old.extension_key = 'official:reading' and old.key = 'library-v1' then 1
      when old.extension_key = 'v2:official:reading' and old.key = 'library-v2' then 2
    end;
  end if;
  if tg_op <> 'DELETE' then
    protocol := case
      when new.extension_key = 'official:reading' and new.key = 'library-v1' then 1
      when new.extension_key = 'v2:official:reading' and new.key = 'library-v2' then 2
    end;
  end if;
  if protocol is null and old_protocol is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.user_id, new.extension_key, new.key) is distinct from
    (old.user_id, old.extension_key, old.key) then
    raise exception 'Reading storage identity is immutable' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then
    protocol := old_protocol;
    row_user := old.user_id;
    if not exists (select from auth.users u where u.id = row_user) then return old; end if;
  else
    row_user := new.user_id;
  end if;
  perform navopath_private.lock_reading(row_user);
  select exists(select from navopath_private.reading_cutover c where c.user_id = row_user and c.operation_id is not null and c.rollback_operation_id is null) into switched;
  if protocol = 1 and switched then
    raise exception 'Reading migrated; update the client to edit' using errcode = 'PT409';
  end if;
  if protocol = 2 then
    if not switched or tg_op = 'DELETE' then
      raise exception 'Reading V2 is read-only; refresh the account migration state' using errcode = 'PT409';
    end if;
    if new.value->'version' is distinct from '2'::jsonb
      or pg_catalog.jsonb_typeof(new.value->'command') is distinct from 'object'
      or coalesce(new.value#>>'{command,kind}', '') not in ('set', 'remove')
      or pg_catalog.jsonb_typeof(new.value#>'{command,operationId}') is distinct from 'string'
      or coalesce(new.value#>>'{command,operationId}', '') !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'
      or (new.value#>>'{command,kind}' = 'set' and new.value#>'{command,value}' is null) then
      raise exception 'Invalid Reading V2 storage command' using errcode = '22023';
    end if;
    if (tg_op = 'INSERT' and new.value#>'{command,expectedRevision}' is distinct from 'null'::jsonb)
      or (tg_op = 'UPDATE' and new.value#>'{command,expectedRevision}' is distinct from pg_catalog.to_jsonb(old.revision::text)) then
      raise exception 'Reading V2 revision changed; refresh before editing' using errcode = '40001';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function navopath_private.guard_reading_value() from public;
create trigger guard_reading_value
before insert or update or delete on public.navopath_extension_values
for each row execute function navopath_private.guard_reading_value();

create function public.cutover_reading_v2(
  p_operation uuid, p_expected_revision bigint, p_expected_legacy jsonb, p_fingerprint text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  previous uuid;
  rollback_id uuid;
  legacy jsonb;
  legacy_revision bigint;
  library jsonb;
begin
  if caller is null then
    raise exception 'Sign in before migrating Reading' using errcode = '42501';
  end if;
  if p_operation is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid Reading migration parameters' using errcode = '22023';
  end if;
  perform navopath_private.lock_reading(caller);
  select operation_id, rollback_operation_id into previous, rollback_id from navopath_private.reading_cutover where user_id = caller;
  if not found then return 'not_enabled'; end if;
  if rollback_id is not null then return 'rolled_back'; end if;
  if previous is not null then
    if previous = p_operation then return 'committed'; end if;
    return 'already_migrated';
  end if;
  -- A plain read avoids locking a legacy row held by a writer waiting for the advisory lock.
  select value, revision into legacy, legacy_revision
  from public.navopath_extension_values where user_id = caller and extension_key = 'official:reading' and key = 'library-v1';
  if legacy_revision is distinct from p_expected_revision or legacy is distinct from p_expected_legacy then return 'conflict'; end if;
  library := coalesce(legacy, '{"version":1,"books":[],"taskLinks":[]}'::jsonb);
  if pg_catalog.jsonb_typeof(library) <> 'object' or library->'version' is distinct from '1'::jsonb
    or pg_catalog.jsonb_typeof(library->'books') is distinct from 'array' then
    raise exception 'Reading library cannot be converted automatically' using errcode = '22023';
  end if;
  library := library || pg_catalog.jsonb_build_object('legacyFingerprint', p_fingerprint);
  update navopath_private.reading_cutover set operation_id = p_operation where user_id = caller;
  insert into public.navopath_extension_values(user_id, extension_key, key, value) values (
    caller, 'v2:official:reading', 'library-v2',
    pg_catalog.jsonb_build_object('version',2,'command',pg_catalog.jsonb_build_object(
      'kind','set','expectedRevision',null,'operationId',p_operation,'value',library)));
  return 'committed';
end;
$$;
revoke all on function public.cutover_reading_v2(uuid,bigint,jsonb,text) from public, anon;
grant execute on function public.cutover_reading_v2(uuid,bigint,jsonb,text) to authenticated;

-- Expose only the current account's migration state to compatible clients.
create function public.reading_v2_cutover_state()
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  previous uuid;
  rollback_id uuid;
begin
  if caller is null then raise exception 'Sign in to read the migration state' using errcode = '42501'; end if;
  select operation_id, rollback_operation_id into previous, rollback_id from navopath_private.reading_cutover where user_id = caller;
  if not found then return 'legacy'; end if;
  if previous is null then return 'eligible'; end if;
  if rollback_id is not null then return 'rolled_back'; end if;
  return 'migrated';
end;
$$;
revoke all on function public.reading_v2_cutover_state() from public, anon;
grant execute on function public.reading_v2_cutover_state() to authenticated;

-- Return the account to V1 at an explicit V2 revision. Keep both the frozen
-- V2 row and the original V1 snapshot, even if V1 changes after rollback.
create function public.rollback_reading_v2(p_operation uuid, p_expected_revision bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  migration_id uuid;
  previous_rollback uuid;
  current_v2 jsonb;
  current_revision bigint;
  prior_v1 jsonb;
  restored jsonb;
begin
  if caller is null then
    raise exception 'Sign in before rolling back Reading' using errcode = '42501';
  end if;
  if p_operation is null or p_expected_revision is null or p_expected_revision <= 0 then
    raise exception 'Invalid Reading rollback parameters' using errcode = '22023';
  end if;
  perform navopath_private.lock_reading(caller);
  select operation_id, rollback_operation_id into migration_id, previous_rollback
  from navopath_private.reading_cutover where user_id = caller;
  if migration_id is null then return 'not_migrated'; end if;
  if previous_rollback is not null then
    if previous_rollback = p_operation then return 'committed'; end if;
    return 'already_rolled_back';
  end if;

  select value, revision into current_v2, current_revision
  from public.navopath_extension_values
  where user_id = caller and extension_key = 'v2:official:reading' and key = 'library-v2';
  if current_revision is distinct from p_expected_revision then return 'conflict'; end if;
  if current_v2#>>'{command,kind}' = 'remove' then
    restored := '{"version":1,"books":[],"taskLinks":[]}'::jsonb;
  else
    restored := current_v2#>'{command,value}';
    if pg_catalog.jsonb_typeof(restored) is distinct from 'object'
      or restored->'version' is distinct from '1'::jsonb
      or pg_catalog.jsonb_typeof(restored->'books') is distinct from 'array'
      or (restored ? 'taskLinks' and pg_catalog.jsonb_typeof(restored->'taskLinks') is distinct from 'array') then
      raise exception 'Reading V2 library cannot be converted automatically' using errcode = '22023';
    end if;
    restored := restored - 'legacyFingerprint';
  end if;

  -- A legacy request may hold the row while waiting for our advisory lock.
  -- Release the advisory lock at the end of this failed RPC and let it drain.
  begin
    select value into prior_v1 from public.navopath_extension_values
    where user_id = caller and extension_key = 'official:reading' and key = 'library-v1' for update nowait;
  exception when lock_not_available then return 'busy';
  end;
  update navopath_private.reading_cutover
  set rollback_operation_id = p_operation, original_v1 = prior_v1 where user_id = caller;
  insert into public.navopath_extension_values(user_id, extension_key, key, value)
  values (caller, 'official:reading', 'library-v1', restored)
  on conflict (user_id, extension_key, key) do update set value = excluded.value;
  return 'committed';
end;
$$;
revoke all on function public.rollback_reading_v2(uuid,bigint) from public, anon;
grant execute on function public.rollback_reading_v2(uuid,bigint) to authenticated;

-- Versioned account preferences stay outside the legacy installed map.
create function public.reading_v2_installation()
returns table(installation text, revision bigint, package jsonb, previous_package jsonb)
language sql stable security definer set search_path = '' as $$
  select c.installation, c.installation_revision, c.installed_package, c.previous_package
  from navopath_private.reading_cutover c
  where c.user_id = (select auth.uid()) and c.operation_id is not null and c.rollback_operation_id is null;
$$;
revoke all on function public.reading_v2_installation() from public, anon;
grant execute on function public.reading_v2_installation() to authenticated;

create function public.set_reading_v2_installation(p_operation uuid, p_expected_revision bigint, p_installation text, p_package jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  previous navopath_private.reading_cutover%rowtype;
begin
  if caller is null then raise exception 'Sign in to manage Reading' using errcode = '42501'; end if;
  if p_operation is null or p_expected_revision is null or p_expected_revision < 0
    or p_installation is null or p_installation not in ('uninstalled', 'disabled', 'enabled') then
    raise exception 'Invalid Reading installation parameters' using errcode = '22023';
  end if;
  if p_installation = 'uninstalled' then
    if p_package is not null then
      raise exception 'An uninstalled Reading account cannot hold an active package' using errcode = '22023';
    end if;
  elsif pg_catalog.jsonb_typeof(p_package) is distinct from 'object'
      or pg_catalog.jsonb_typeof(p_package->'version') is distinct from 'string'
      or pg_catalog.jsonb_typeof(p_package->'sha256') is distinct from 'string'
      or coalesce(p_package->>'version', '') !~ '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'
      or coalesce(p_package->>'sha256', '') !~ '^[0-9a-f]{64}$'
      or p_package - 'version' - 'sha256' <> '{}'::jsonb then
    raise exception 'Invalid Reading package reference' using errcode = '22023';
  end if;

  perform navopath_private.lock_reading(caller);
  select * into previous from navopath_private.reading_cutover where user_id = caller;
  if previous.operation_id is null or previous.rollback_operation_id is not null then return 'not_migrated'; end if;
  if previous.installation_operation_id = p_operation then
    if previous.installation = p_installation and previous.installed_package is not distinct from p_package then return 'committed'; end if;
    return 'conflict';
  end if;
  if previous.installation_revision <> p_expected_revision then return 'conflict'; end if;
  update navopath_private.reading_cutover
  set installation = p_installation,
      installation_revision = previous.installation_revision + 1,
      installation_operation_id = p_operation,
      installed_package = p_package,
      previous_package = case
        when p_installation = 'uninstalled' then null
        when p_package is distinct from previous.installed_package then previous.installed_package
        else previous.previous_package
      end
  where user_id = caller;
  return 'committed';
end;
$$;
revoke all on function public.set_reading_v2_installation(uuid,bigint,text,jsonb) from public, anon;
grant execute on function public.set_reading_v2_installation(uuid,bigint,text,jsonb) to authenticated;

-- One statement reads the cutover state and package preferences from the
-- same account snapshot.
create function public.reading_v2_account()
returns table(mode text, installation text, revision bigint, package jsonb, previous_package jsonb)
language sql stable security definer set search_path = '' as $$
  select s.mode, i.installation, i.revision, i.package, i.previous_package
  from public.reading_v2_cutover_state() s(mode)
  left join public.reading_v2_installation() i on s.mode = 'migrated';
$$;
revoke all on function public.reading_v2_account() from public, anon;
grant execute on function public.reading_v2_account() to authenticated;

notify pgrst, 'reload schema';
