-- Private Postgres entrypoint for explicit per-task Todoist outbound export.
-- Accessed exclusively via Cloudflare Hyperdrive using a least-privilege role.
create table if not exists navopath_connect.todoist_outbound_attempts (
  uid uuid references auth.users on delete cascade,
  account text not null,
  task_id text not null,
  snapshot text not null,
  baseline jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  primary key (uid, account, task_id)
);

alter table navopath_connect.todoist_outbound_attempts
  add column if not exists baseline jsonb not null default '{}'::jsonb;

revoke all on navopath_connect.todoist_outbound_attempts from public, anon, authenticated;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'todoist_worker_outbound') then
    create role todoist_worker_outbound nologin;
  end if;
end $$;

create schema if not exists todoist_worker_private;
revoke all on schema todoist_worker_private from public, anon, authenticated;
grant usage on schema todoist_worker_private to todoist_worker_outbound;

create or replace function todoist_worker_private.outbound(
  p_op text,
  p_uid uuid,
  p_generation uuid,
  p_lease uuid,
  p_args jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  l navopath_connect.links;
  selection jsonb;
  task_base jsonb;
  remote_id text;
  mapping_key text;
  attempt navopath_connect.todoist_outbound_attempts;
begin
  select * into strict l
  from navopath_connect.links
  where uid = p_uid
    and provider = 'todoist'
    and generation = p_generation
    and lease = p_lease
    and lease_until > now()
    and not paused
  for update;

  if not l.writable or not coalesce((l.rule->>'write')::boolean, false) or l.scope is null then
    raise exception 'Write disabled' using errcode = 'PT403';
  end if;

  if p_op in ('preview', 'reserve') then
    select coalesce(jsonb_agg(fields order by ord), '[]'::jsonb)
    into selection
    from (
      select
        n as ord,
        jsonb_build_object(
          'id', t->>'id',
          'title', t->>'title',
          'dueDate', nullif(t->>'dueDate', '')
        ) as fields
      from public.dayflow_profiles d,
        jsonb_array_elements(coalesce(d.data->'tasks', '[]'::jsonb)) with ordinality as tasks(t, n)
      where d.user_id = p_uid
        and coalesce(t->>'id', '') <> ''
        and length(t->>'id') <= 240
        and nullif(btrim(t->>'title'), '') is not null
        and length(t->>'title') <= 300
        and coalesce(t->>'completed', 'false') = 'false'
        and coalesce(t->>'archived', 'false') = 'false'
        and (nullif(t->>'dueDate', '') is not null or l.scope = 'all')
        and (p_op = 'preview' or t->>'id' = p_args->>'taskId')
        and not exists (
          select 1
          from navopath_connect.imports m
          where m.uid = p_uid and m.task_id = t->>'id'
        )
      order by n
      limit 100
    ) q;

    if p_op = 'preview' then
      return selection;
    end if;

    if selection->0 is null
      or coalesce(p_args->>'snapshot', '') !~ '^[a-f0-9]{64}$'
      or selection->0 is distinct from p_args->'expected' then
      return '{"reservation":"changed"}'::jsonb;
    end if;

    task_base := jsonb_build_object(
      'title', selection->0->>'title',
      'dueDate', selection->0->'dueDate',
      'completed', false
    );

    insert into navopath_connect.todoist_outbound_attempts (uid, account, task_id, snapshot, baseline)
    values (p_uid, l.account, p_args->>'taskId', p_args->>'snapshot', task_base)
    on conflict do nothing;

    select * into strict attempt
    from navopath_connect.todoist_outbound_attempts
    where uid = p_uid and account = l.account and task_id = p_args->>'taskId';

    if attempt.snapshot <> p_args->>'snapshot' then
      return '{"reservation":"changed"}'::jsonb;
    end if;

    return jsonb_build_object(
      'reservation', 'ok',
      'allowCreate', attempt.started_at > now() - interval '13 days'
    );
  elsif p_op = 'link' then
    remote_id := p_args->>'externalId';
    if coalesce(remote_id, '') !~ '^[A-Za-z0-9_-]{1,240}$'
      or coalesce(p_args->>'taskId', '') = '' then
      raise exception 'Invalid mapping';
    end if;

    select * into attempt
    from navopath_connect.todoist_outbound_attempts
    where uid = p_uid
      and account = l.account
      and task_id = p_args->>'taskId'
      and snapshot = p_args->>'snapshot';

    if not found then
      raise exception 'Invalid mapping';
    end if;

    -- Match JavaScript JSON.stringify(["Todoist", externalId]) with no space after the comma.
    mapping_key := '["Todoist",' || to_json(remote_id)::text || ']';

    if exists (
      select 1
      from navopath_connect.imports
      where uid = p_uid
        and provider = 'todoist'
        and account = l.account
        and (task_id = p_args->>'taskId' or external_id = mapping_key)
    ) then
      return jsonb_build_object(
        'linked',
        exists (
          select 1
          from navopath_connect.imports
          where uid = p_uid
            and provider = 'todoist'
            and account = l.account
            and task_id = p_args->>'taskId'
            and external_id = mapping_key
        )
      );
    end if;

    insert into navopath_connect.imports (uid, provider, account, external_id, task_id, baseline)
    values (p_uid, 'todoist', l.account, mapping_key, p_args->>'taskId', attempt.baseline);

    return '{"linked":true}'::jsonb;
  end if;

  raise exception 'Invalid operation';
end $$;

revoke all on function todoist_worker_private.outbound(text, uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function todoist_worker_private.outbound(text, uuid, uuid, uuid, jsonb) to todoist_worker_outbound;
