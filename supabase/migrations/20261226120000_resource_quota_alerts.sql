-- Extend resource monitoring with Supabase DB & egress quota state and pre-limit admin alerts.
-- Keep metering outside the public API schema. Never store task bodies or tokens.
create table if not exists navopath_meter.quota_state (
  scope text primary key,
  egress_bytes bigint not null default 0 check (egress_bytes >= 0),
  egress_limit_bytes bigint not null default 5368709120 check (egress_limit_bytes > 0),
  egress_source text not null default 'estimated' check (egress_source in ('reported', 'estimated', 'unavailable')),
  db_bytes bigint not null default 0 check (db_bytes >= 0),
  db_limit_bytes bigint not null default 524288000 check (db_limit_bytes > 0),
  upstream_status text not null default 'healthy' check (upstream_status in ('healthy', 'warning', 'critical', 'quota_exceeded')),
  last_error text,
  updated_at timestamptz not null default now()
);
alter table navopath_meter.quota_state enable row level security;
revoke all on table navopath_meter.quota_state from public, anon, authenticated;

-- Drop the previous 4-arg overload to prevent PostgREST PGRST203 ambiguity.
drop function if exists public.navopath_resource_admin(text, uuid, text, integer);

create function public.navopath_resource_admin(
  p_action text,
  p_actor uuid default null,
  p_subject text default null,
  p_rpm integer default null,
  p_payload jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  data jsonb;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_db_bytes bigint;
  v_db_limit bigint;
  v_egress_bytes bigint;
  v_egress_limit bigint;
  v_egress_source text;
  v_db_pct numeric;
  v_egress_pct numeric;
  v_status text;
  v_last_error text;
  v_avg_profile_bytes bigint;
  v_daily_requests bigint;
  v_day_slot timestamptz := date_trunc('day', now());
  v_admin_count integer;
  v_quota navopath_meter.quota_state%rowtype;
  v_quota_found boolean := false;
begin
  if p_action = 'limit' then
    if p_actor is null or p_subject is null or (p_subject not in ('global', 'default') and not exists (select from auth.users where id::text = p_subject)) then
      raise exception 'Invalid subject';
    end if;
    insert into navopath_meter.limits values (p_subject, p_rpm)
      on conflict (subject) do update set rpm = excluded.rpm;
    insert into public.navopath_admin_audit_logs(actor_user_id, action, target_type, target_id, payload)
      values (p_actor, 'resources.limit', 'rate', p_subject, jsonb_build_object('rpm', p_rpm));

  elsif p_action = 'quota_report' then
    v_db_bytes := pg_database_size(current_database());
    v_db_limit := coalesce(nullif((v_payload->>'dbLimitBytes')::bigint, 0), 524288000);
    if v_db_limit <= 0 then
      v_db_limit := 524288000;
    end if;
    v_egress_limit := coalesce(nullif((v_payload->>'egressLimitBytes')::bigint, 0), 5368709120);
    if v_egress_limit <= 0 then
      v_egress_limit := 5368709120;
    end if;

    if jsonb_typeof(v_payload->'egressBytes') = 'number' then
      v_egress_bytes := greatest(0, (v_payload->>'egressBytes')::bigint);
      v_egress_source := case
        when v_payload->>'egressSource' in ('reported', 'estimated', 'unavailable') then v_payload->>'egressSource'
        else 'reported'
      end;
    else
      select greatest(1024, coalesce(avg(coalesce(pg_column_size(dp.data), 0) + coalesce(pg_column_size(dp.settings), 0)), 262144)::bigint)
        into v_avg_profile_bytes
        from public.dayflow_profiles dp;
      select coalesce(sum(m.accepted), 0)::bigint
        into v_daily_requests
        from navopath_meter.minutes m
        where m.slot > now() - interval '24 hours';
      v_egress_bytes := greatest(0, v_daily_requests * 30 * coalesce(v_avg_profile_bytes, 262144));
      v_egress_source := 'estimated';
    end if;

    v_db_pct := round((v_db_bytes::numeric * 100) / v_db_limit, 1);
    v_egress_pct := round((v_egress_bytes::numeric * 100) / v_egress_limit, 1);
    v_last_error := nullif(left(coalesce(v_payload->>'lastError', ''), 500), '');

    v_status := case
      when v_payload->>'upstreamStatus' = 'quota_exceeded' then 'quota_exceeded'
      when v_db_pct >= 85 or v_egress_pct >= 85 then 'critical'
      when v_db_pct >= 70 or v_egress_pct >= 70 then 'warning'
      else 'healthy'
    end;

    insert into navopath_meter.quota_state (
      scope, egress_bytes, egress_limit_bytes, egress_source,
      db_bytes, db_limit_bytes, upstream_status, last_error, updated_at
    )
    values (
      'supabase', v_egress_bytes, v_egress_limit, v_egress_source,
      v_db_bytes, v_db_limit, v_status, v_last_error, now()
    )
    on conflict (scope) do update set
      egress_bytes = excluded.egress_bytes,
      egress_limit_bytes = excluded.egress_limit_bytes,
      egress_source = excluded.egress_source,
      db_bytes = excluded.db_bytes,
      db_limit_bytes = excluded.db_limit_bytes,
      upstream_status = excluded.upstream_status,
      last_error = excluded.last_error,
      updated_at = now();

    if v_db_pct >= 70 then
      insert into navopath_meter.alerts as a (slot, subject, severity)
      values (v_day_slot, 'supabase_db', case when v_db_pct >= 85 then 'critical' else 'warning' end)
      on conflict (slot, subject) do update set
        hits = a.hits + 1,
        last_seen = now(),
        sent = case when a.severity <> 'critical' and excluded.severity = 'critical' then null else a.sent end,
        lease = case when a.severity <> 'critical' and excluded.severity = 'critical' then null else a.lease end,
        severity = case when a.severity = 'critical' or excluded.severity = 'critical' then 'critical' else excluded.severity end;
    end if;

    if v_egress_pct >= 70 or v_status = 'quota_exceeded' then
      insert into navopath_meter.alerts as a (slot, subject, severity)
      values (
        v_day_slot,
        'supabase_egress',
        case when v_egress_pct >= 85 or v_status = 'quota_exceeded' then 'critical' else 'warning' end
      )
      on conflict (slot, subject) do update set
        hits = a.hits + 1,
        last_seen = now(),
        sent = case when a.severity <> 'critical' and excluded.severity = 'critical' then null else a.sent end,
        lease = case when a.severity <> 'critical' and excluded.severity = 'critical' then null else a.lease end,
        severity = case when a.severity = 'critical' or excluded.severity = 'critical' then 'critical' else excluded.severity end;
    end if;

    select count(*)::integer
      into v_admin_count
      from public.navopath_admin_users a
      join auth.users u on u.id = a.user_id
      where a.role in ('owner', 'admin') and u.email_confirmed_at is not null and u.email is not null;

    return jsonb_build_object(
      'dbBytes', v_db_bytes,
      'dbLimitBytes', v_db_limit,
      'dbPct', v_db_pct,
      'egressBytes', v_egress_bytes,
      'egressLimitBytes', v_egress_limit,
      'egressPct', v_egress_pct,
      'egressSource', v_egress_source,
      'upstreamStatus', v_status,
      'lastError', v_last_error,
      'updatedAt', now(),
      'adminRecipientsCount', v_admin_count
    );

  elsif p_action in ('mail', 'cleanup') then
    delete from navopath_meter.minutes where slot < now() - interval '8 days';
    delete from navopath_meter.alerts where slot < now() - interval '30 days';
    if p_action = 'cleanup' then
      return '{}';
    end if;
    with claimed as (
      update navopath_meter.alerts set lease = now() + interval '10 minutes'
      where (slot, subject) in (
        select slot, subject
        from navopath_meter.alerts
        where slot > now() - interval '24 hours'
          and sent is null
          and (lease is null or lease < now())
          and (
            severity = 'critical'
            or (subject in ('supabase_egress', 'supabase_db') and severity in ('warning', 'critical'))
          )
        order by slot
        limit 20
        for update skip locked
      )
      returning slot, subject, severity, hits
    )
    select jsonb_build_object(
      'items', coalesce(jsonb_agg(claimed), '[]'),
      'recipients', (
        select coalesce(jsonb_agg(distinct u.email order by u.email), '[]')
        from public.navopath_admin_users a
        join auth.users u on u.id = a.user_id
        where a.role in ('owner', 'admin') and u.email_confirmed_at is not null and u.email is not null
      )
    )
    into data
    from claimed;
    return data;

  elsif p_action = 'sent' then
    update navopath_meter.alerts set sent = now() where subject = p_subject and slot = to_timestamp(p_rpm) and lease > now();
    return '{}';

  elsif p_action <> 'overview' then
    raise exception 'Invalid action';
  end if;

  v_db_bytes := pg_database_size(current_database());
  select * into v_quota from navopath_meter.quota_state where scope = 'supabase';
  v_quota_found := found;
  select count(*)::integer
    into v_admin_count
    from public.navopath_admin_users a
    join auth.users u on u.id = a.user_id
    where a.role in ('owner', 'admin') and u.email_confirmed_at is not null and u.email is not null;

  v_db_limit := case when v_quota_found then v_quota.db_limit_bytes else 524288000 end;
  v_egress_limit := case when v_quota_found then v_quota.egress_limit_bytes else 5368709120 end;
  v_db_pct := round((v_db_bytes::numeric * 100) / v_db_limit, 1);
  v_egress_pct := case when v_quota_found then round((v_quota.egress_bytes::numeric * 100) / v_egress_limit, 1) else null end;

  v_status := case
    when v_quota_found and v_quota.upstream_status = 'quota_exceeded' then 'quota_exceeded'
    when v_db_pct >= 85 or coalesce(v_egress_pct, 0) >= 85 then 'critical'
    when v_db_pct >= 70 or coalesce(v_egress_pct, 0) >= 70 then 'warning'
    else 'healthy'
  end;

  select jsonb_build_object(
    'databaseBytes', v_db_bytes,
    'limits', (select jsonb_object_agg(subject, rpm) from navopath_meter.limits),
    'usage', (
      select coalesce(jsonb_agg(t), '[]')
      from (
        select source, sum(accepted) accepted, sum(denied) denied
        from navopath_meter.minutes
        where slot > now() - interval '24 hours'
        group by source
        order by source
      ) t
    ),
    'peak', (
      select coalesce(max(requests), 0)
      from (
        select sum(accepted) requests
        from navopath_meter.minutes
        where slot > now() - interval '24 hours'
        group by slot
      ) x
    ),
    'current', (
      select coalesce(sum(accepted), 0)
      from navopath_meter.minutes
      where slot = date_trunc('minute', now())
    ),
    'alerts', (
      select coalesce(jsonb_agg(t), '[]')
      from (
        select slot, subject, severity, hits, last_seen, sent
        from navopath_meter.alerts
        order by last_seen desc
        limit 100
      ) t
    ),
    'accounts', (
      select coalesce(jsonb_agg(t), '[]')
      from (
        select uid, sum(accepted) requests, sum(denied) denied
        from navopath_meter.minutes
        where slot > now() - interval '24 hours'
        group by uid
        order by sum(denied) desc, sum(accepted) desc
        limit 30
      ) t
    ),
    'quota', jsonb_build_object(
      'dbBytes', v_db_bytes,
      'dbLimitBytes', v_db_limit,
      'dbPct', v_db_pct,
      'egressBytes', case when v_quota_found then v_quota.egress_bytes else null end,
      'egressLimitBytes', v_egress_limit,
      'egressPct', v_egress_pct,
      'egressSource', case when v_quota_found then v_quota.egress_source else 'unavailable' end,
      'upstreamStatus', v_status,
      'lastError', case when v_quota_found then v_quota.last_error else null end,
      'updatedAt', case when v_quota_found then v_quota.updated_at else null end,
      'adminRecipientsCount', v_admin_count
    )
  ) into data;
  return data;
end $$;

revoke all on function public.navopath_resource_admin(text, uuid, text, integer, jsonb) from public, anon, authenticated;
grant execute on function public.navopath_resource_admin(text, uuid, text, integer, jsonb) to service_role;
