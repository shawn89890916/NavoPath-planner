create table public.ai_managed_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  chat_count integer not null default 0 check (chat_count >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, week_start)
);
alter table public.ai_managed_usage enable row level security;
revoke all on public.ai_managed_usage from public, anon, authenticated;
grant select on public.ai_managed_usage to authenticated;
grant select, insert, update, delete on public.ai_managed_usage to service_role;
create policy own_usage on public.ai_managed_usage for select to authenticated
  using (user_id = (select auth.uid()));

create function public.get_ai_managed_chat_quota(p_user_id uuid, p_week_start date, p_limit integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('allowed', n < p_limit, 'used', n, 'limit', p_limit,
                            'remaining', greatest(0, p_limit - n))
  from (select coalesce((select chat_count from public.ai_managed_usage
         where user_id = p_user_id and week_start = p_week_start), 0) as n) counts;
$$;

create function public.consume_ai_managed_chat_quota(p_user_id uuid, p_week_start date, p_limit integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if p_limit is null or p_limit < 1 then raise exception 'Invalid quota limit'; end if;
  insert into public.ai_managed_usage as u (user_id, week_start, chat_count)
    values (p_user_id, p_week_start, 1)
    on conflict (user_id, week_start) do update
      set chat_count = u.chat_count + 1, updated_at = now()
      where u.chat_count < p_limit
    returning chat_count into n;
  if not found then
    return public.get_ai_managed_chat_quota(p_user_id, p_week_start, p_limit);
  end if;
  return jsonb_build_object('allowed', true, 'used', n, 'limit', p_limit, 'remaining', p_limit - n);
end;
$$;
revoke all on function public.consume_ai_managed_chat_quota(uuid,date,integer) from public, anon, authenticated;
revoke all on function public.get_ai_managed_chat_quota(uuid,date,integer) from public, anon, authenticated;
grant execute on function public.consume_ai_managed_chat_quota(uuid,date,integer) to service_role;
grant execute on function public.get_ai_managed_chat_quota(uuid,date,integer) to authenticated, service_role;
