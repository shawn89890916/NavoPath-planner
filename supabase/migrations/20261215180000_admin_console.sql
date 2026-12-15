create table if not exists public.navopath_admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('owner','admin','reviewer')),
  note text not null default '' check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.navopath_admin_users enable row level security;
revoke all on public.navopath_admin_users from public, anon, authenticated;
grant all on public.navopath_admin_users to service_role;

create table if not exists public.navopath_admin_audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_email text not null default '',
  action text not null check (char_length(action) between 1 and 120),
  target_type text not null check (char_length(target_type) between 1 and 80),
  target_id text not null default '' check (char_length(target_id) <= 200),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.navopath_admin_audit_logs enable row level security;
revoke all on public.navopath_admin_audit_logs from public, anon, authenticated;
grant all on public.navopath_admin_audit_logs to service_role;

create table if not exists public.ai_managed_quota_overrides (
  user_id uuid primary key references auth.users(id) on delete cascade,
  weekly_limit integer not null check (weekly_limit between 0 and 10000),
  expires_at timestamptz,
  reason text not null default '' check (char_length(reason) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.ai_managed_quota_overrides enable row level security;
revoke all on public.ai_managed_quota_overrides from public, anon, authenticated;
grant all on public.ai_managed_quota_overrides to service_role;

create table if not exists public.navopath_extension_submissions (
  id uuid primary key default gen_random_uuid(),
  extension_id text not null check (extension_id ~ '^[a-z0-9][a-z0-9._-]{0,79}$'),
  kind text not null check (kind in ('plugin','theme')),
  name text not null check (char_length(name) between 1 and 200),
  version text not null check (version ~ '^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$'),
  api_version integer not null check (api_version in (1,2)),
  author text not null check (char_length(author) between 1 and 200),
  submitter_user_id uuid references auth.users(id) on delete set null,
  package_url text not null default '' check (char_length(package_url) <= 2000),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  manifest jsonb not null,
  validation_report jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','approved','rejected','published','archived')),
  review_note text not null default '' check (char_length(review_note) <= 2000),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.navopath_extension_submissions enable row level security;
revoke all on public.navopath_extension_submissions from public, anon, authenticated;
grant all on public.navopath_extension_submissions to service_role;

create table if not exists public.navopath_platform_config (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9._-]{0,79}$'),
  category text not null check (category in ('feature_flag','announcement','release','ai_quota')),
  value jsonb not null default '{}'::jsonb,
  description text not null default '' check (char_length(description) <= 500),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.navopath_platform_config enable row level security;
revoke all on public.navopath_platform_config from public, anon, authenticated;
grant all on public.navopath_platform_config to service_role;

create index if not exists navopath_admin_audit_logs_created_idx
  on public.navopath_admin_audit_logs(created_at desc);
create index if not exists navopath_extension_submissions_status_idx
  on public.navopath_extension_submissions(status, created_at desc);

insert into public.navopath_platform_config (key, category, value) values
  ('ai_managed_weekly_limit','ai_quota','{"limit":35}'),
  ('desktop_beta_channel','release','{"enabled":true,"latestBetaTag":"","notes":""}'),
  ('plugin_runtime_v2_preview','feature_flag','{"enabled":true,"rollout":"beta"}'),
  ('global_announcement','announcement','{"enabled":false,"severity":"info","zh":"","en":"","platforms":["web","desktop"]}')
on conflict (key) do nothing;

create or replace function public.resolve_ai_managed_chat_limit(p_user_id uuid, p_default_limit integer)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select weekly_limit from public.ai_managed_quota_overrides
     where user_id = p_user_id and (expires_at is null or expires_at > now())),
    (select case when value->>'limit' ~ '^([0-9]{1,4}|10000)$' then (value->>'limit')::integer end
     from public.navopath_platform_config where key = 'ai_managed_weekly_limit'),
    greatest(0, coalesce(p_default_limit, 35)));
$$;

create or replace function public.get_ai_managed_chat_quota(p_user_id uuid, p_week_start date, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  effective_limit integer;
  n integer;
begin
  if auth.role() is distinct from 'service_role' and auth.uid() is distinct from p_user_id then
    raise exception 'Forbidden';
  end if;
  effective_limit := public.resolve_ai_managed_chat_limit(p_user_id, p_limit);
  select coalesce(max(chat_count), 0) into n from public.ai_managed_usage
    where user_id = p_user_id and week_start = p_week_start;
  return jsonb_build_object('allowed', n < effective_limit, 'used', n, 'limit', effective_limit,
                            'remaining', greatest(0, effective_limit - n));
end;
$$;

create or replace function public.consume_ai_managed_chat_quota(p_user_id uuid, p_week_start date, p_limit integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  effective_limit integer := public.resolve_ai_managed_chat_limit(p_user_id, p_limit);
  n integer;
begin
  if effective_limit > 0 then
    insert into public.ai_managed_usage as u (user_id, week_start, chat_count)
      values (p_user_id, p_week_start, 1)
      on conflict (user_id, week_start) do update
        set chat_count = u.chat_count + 1, updated_at = now()
        where u.chat_count < effective_limit
      returning chat_count into n;
    if found then
      return jsonb_build_object('allowed', true, 'used', n, 'limit', effective_limit, 'remaining', effective_limit - n);
    end if;
  end if;
  select coalesce(max(chat_count), 0) into n from public.ai_managed_usage
    where user_id = p_user_id and week_start = p_week_start;
  return jsonb_build_object('allowed', false, 'used', n, 'limit', effective_limit, 'remaining', 0);
end;
$$;

revoke all on function public.resolve_ai_managed_chat_limit(uuid,integer) from public, anon, authenticated;
revoke all on function public.consume_ai_managed_chat_quota(uuid,date,integer) from public, anon, authenticated;
revoke all on function public.get_ai_managed_chat_quota(uuid,date,integer) from public, anon, authenticated;
grant execute on function public.resolve_ai_managed_chat_limit(uuid,integer) to service_role;
grant execute on function public.consume_ai_managed_chat_quota(uuid,date,integer) to service_role;
grant execute on function public.get_ai_managed_chat_quota(uuid,date,integer) to authenticated, service_role;

-- Aggregate in Postgres so counts are independent of the REST row cap.
create or replace function public.navopath_admin_overview(p_week date, p_default_limit integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'users', (select count(*) from auth.users),
    'pendingSubmissions', (select count(*) from public.navopath_extension_submissions where status = 'pending'),
    'failedEvents', (select count(*) from public.navopath_workspace_events where status = 'failed'),
    'activeMcpTokens', (select count(*) from public.navopath_mcp_tokens where revoked_at is null),
    'errorCalendars', (select count(*) from public.navopath_calendar_sources where sync_status = 'error'),
    'errorBridges', (select count(*) from public.navopath_sync_bridge_status where status = 'error'),
    'activeOverrides', (select count(*) from public.ai_managed_quota_overrides where expires_at is null or expires_at > now()),
    'weeklyAiChats', (select coalesce(sum(chat_count),0) from public.ai_managed_usage where week_start = p_week),
    'weeklyLimit', public.resolve_ai_managed_chat_limit(null, p_default_limit)
  );
$$;
revoke all on function public.navopath_admin_overview(date,integer) from public, anon, authenticated;
grant execute on function public.navopath_admin_overview(date,integer) to service_role;

-- The previous development signature lacked the reason OUT column.
drop function if exists public.navopath_admin_list_users(text,integer,integer,date,integer);
-- Search before pagination. Never serialize a whole Auth or profile row.
create or replace function public.navopath_admin_list_users(
  p_search text, p_page integer, p_per_page integer, p_week date, p_default_limit integer
)
returns table(user_id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz,
  used integer, effective_limit integer, weekly_limit integer, expires_at timestamptz, reason text, total bigint)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email::text, u.created_at, u.last_sign_in_at, coalesce(a.chat_count,0),
    public.resolve_ai_managed_chat_limit(u.id,p_default_limit), o.weekly_limit, o.expires_at, o.reason, count(*) over()
  from auth.users u
  left join public.ai_managed_usage a on a.user_id = u.id and a.week_start = p_week
  left join public.ai_managed_quota_overrides o on o.user_id = u.id
  where p_search = '' or strpos(lower(u.email),lower(p_search)) > 0 or strpos(u.id::text,lower(p_search)) > 0
  order by u.created_at desc, u.id
  limit least(50,greatest(1,p_per_page)) offset (greatest(1,p_page)::bigint - 1) * least(50,greatest(1,p_per_page));
$$;
revoke all on function public.navopath_admin_list_users(text,integer,integer,date,integer) from public, anon, authenticated;
grant execute on function public.navopath_admin_list_users(text,integer,integer,date,integer) to service_role;

-- The Edge Function supplies validated fields and a verified actor. Commit the audit
-- in the same transaction, excluding manifests, free text, and config bodies.
create or replace function public.navopath_admin_write(
  p_actor uuid, p_email text, p_action text, p_type text, p_id text, p_values jsonb, p_audit jsonb
)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  case p_action
    when 'users.set_ai_quota_override' then
      if p_values->'weekly_limit' = 'null'::jsonb then
        delete from public.ai_managed_quota_overrides where user_id = p_id::uuid;
      else
        insert into public.ai_managed_quota_overrides(user_id,weekly_limit,expires_at,reason,updated_by)
          values (p_id::uuid,(p_values->>'weekly_limit')::integer,(p_values->>'expires_at')::timestamptz,
                  p_values->>'reason',p_actor)
          on conflict (user_id) do update set weekly_limit = excluded.weekly_limit, expires_at = excluded.expires_at,
            reason = excluded.reason, updated_by = p_actor, updated_at = now();
      end if;
    when 'users.reset_ai_usage' then
      delete from public.ai_managed_usage where user_id = p_id::uuid and week_start = (p_values->>'week_start')::date;
    when 'extensions.create_submission' then
      insert into public.navopath_extension_submissions
        (id,extension_id,kind,name,version,api_version,author,submitter_user_id,package_url,sha256,manifest,validation_report)
      values (p_id::uuid,p_values->>'extension_id',p_values->>'kind',p_values->>'name',p_values->>'version',
        (p_values->>'api_version')::integer,p_values->>'author',p_actor,p_values->>'package_url',p_values->>'sha256',
        p_values->'manifest',p_values->'validation_report');
    when 'extensions.review_submission' then
      update public.navopath_extension_submissions set status = p_values->>'status', review_note = p_values->>'review_note',
        reviewed_by = p_actor, reviewed_at = now(), updated_at = now()
        where id = p_id::uuid and (
          (status = 'pending' and p_values->>'status' in ('approved','rejected'))
          or (p_values->>'actor_role' in ('admin','owner') and (
            (status in ('pending','approved','rejected','published') and p_values->>'status' = 'archived')
            or (status = 'approved' and p_values->>'status' in ('published','rejected'))
            or (status = 'rejected' and p_values->>'status' = 'pending')
          ))
        );
      if not found then raise exception 'Submission unavailable' using errcode = 'PT409'; end if;
    when 'diagnostics.revoke_mcp_token' then
      update public.navopath_mcp_tokens set revoked_at = now() where id = p_id::uuid and revoked_at is null;
      if not found then raise exception 'Token unavailable' using errcode = 'PT409'; end if;
    when 'diagnostics.retry_workspace_event' then
      update public.navopath_workspace_events set status = 'pending', failure_reason = null,
        processing_started_at = null, processed_at = null where id = p_id::uuid and status = 'failed';
      if not found then raise exception 'Event unavailable' using errcode = 'PT409'; end if;
    when 'ops.upsert_config' then
      insert into public.navopath_platform_config(key,category,value,description,updated_by)
        values (p_id,p_values->>'category',p_values->'value',p_values->>'description',p_actor)
        on conflict (key) do update set category = excluded.category, value = excluded.value,
          description = excluded.description, updated_by = p_actor, updated_at = now();
    else raise exception 'Unknown action';
  end case;
  insert into public.navopath_admin_audit_logs(actor_user_id,actor_email,action,target_type,target_id,payload)
    values (p_actor,p_email,p_action,p_type,p_id,p_audit);
end;
$$;
revoke all on function public.navopath_admin_write(uuid,text,text,text,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.navopath_admin_write(uuid,text,text,text,text,jsonb,jsonb) to service_role;

notify pgrst, 'reload schema';
