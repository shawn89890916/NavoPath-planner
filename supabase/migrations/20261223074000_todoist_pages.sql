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
    with eligible as materialized (
      select
        n as ord, coalesce(t->>'projectId','') as project,
        jsonb_build_object(
          'id', t->>'id',
          'title', t->>'title',
          'dueDate', nullif(t->>'dueDate', '')
        ) || jsonb_strip_nulls(jsonb_build_object(
          'notes',nullif(t->>'notes',''),
          'priority',case t->>'priority' when 'high' then 4 when 'medium' then 3 when 'low' then 2 end
        )) as fields
      from (select navopath_connect.space_data(p_uid,l.workspace_id) as data) d,
        jsonb_array_elements(coalesce(d.data->'tasks', '[]'::jsonb)) with ordinality as tasks(t, n)
      where true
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
          where m.uid = p_uid and m.workspace_id is not distinct from l.workspace_id and m.task_id = t->>'id'
        )
        and (p_op='reserve' or length(coalesce(t->>'notes',''))<=3000)
    ), page as (
      select fields,ord from eligible
      where p_op='reserve' or p_args->>'project' is null or project=p_args->>'project'
      order by ord limit 100 offset case when p_op='preview' then greatest(0,(p_args->>'page')::int)*100 else 0 end
    )
    select case when p_op='preview' and p_args ? 'page' then
      jsonb_build_object(
        'tasks',coalesce((select jsonb_agg(fields order by ord) from page),'[]'::jsonb),
        'groups',coalesce((select jsonb_agg(g order by project) from (
          select project,count(*) as total from eligible group by project
        ) g),'[]'::jsonb)
      )
    else coalesce((select jsonb_agg(fields order by ord) from page),'[]'::jsonb) end
    into selection;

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

    insert into navopath_connect.todoist_outbound_attempts (uid, account, task_id, snapshot, baseline, workspace_id)
    values (p_uid, l.account, p_args->>'taskId', p_args->>'snapshot', task_base,l.workspace_id)
    on conflict do nothing;

    select * into strict attempt
    from navopath_connect.todoist_outbound_attempts
    where uid = p_uid and workspace_id is not distinct from l.workspace_id and account = l.account and task_id = p_args->>'taskId';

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
    where uid = p_uid and workspace_id is not distinct from l.workspace_id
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
      where uid = p_uid and workspace_id is not distinct from l.workspace_id
        and provider = 'todoist'
        and account = l.account
        and (task_id = p_args->>'taskId' or external_id = mapping_key)
    ) then
      return jsonb_build_object(
        'linked',
        exists (
          select 1
          from navopath_connect.imports
          where uid = p_uid and workspace_id is not distinct from l.workspace_id
            and provider = 'todoist'
            and account = l.account
            and task_id = p_args->>'taskId'
            and external_id = mapping_key
        )
      );
    end if;

    insert into navopath_connect.imports (uid, provider, account, external_id, task_id, baseline, workspace_id)
    values (p_uid, 'todoist', l.account, mapping_key, p_args->>'taskId', attempt.baseline,l.workspace_id);

    return '{"linked":true}'::jsonb;
  end if;

  raise exception 'Invalid operation';
end $$;
