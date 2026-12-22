-- Keep metering outside the public API schema. Never store task bodies or tokens.
create schema if not exists navopath_meter;
revoke all on schema navopath_meter from public,anon,authenticated;
create table navopath_meter.limits (
  subject text primary key, rpm integer not null check(rpm between 1 and 100000)
);
insert into navopath_meter.limits values ('global',1000),('default',120);
create table navopath_meter.minutes(
  slot timestamptz, uid uuid references auth.users on delete cascade, source text,
  accepted integer not null default 0, denied integer not null default 0,
  primary key(slot,uid,source)
);
create table navopath_meter.alerts(
  slot timestamptz, subject text, severity text not null, hits integer not null default 1,
  last_seen timestamptz not null default now(), sent timestamptz, lease timestamptz,
  primary key(slot,subject)
);
revoke all on all tables in schema navopath_meter from public,anon,authenticated;

create function public.navopath_admit(p_user uuid,p_source text,p_gateway text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  m timestamptz:=date_trunc('minute',now()); total int; personal int; cap int; usercap int;
  pct int; ok boolean; cause text;
begin
 if p_user is null or p_source is null or p_source not in ('mcp','connector','scheduled','webhook') then raise exception 'Invalid subject'; end if;
 if auth.role() is distinct from 'service_role' and (p_source='mcp' or not exists(
   select from navopath_connect.gateway where digest=encode(sha256(convert_to(p_gateway,'utf8')),'hex')
 )) then raise exception 'Forbidden' using errcode='PT403'; end if;
 -- Serialize the short admission transaction, never a remote call.
 perform pg_advisory_xact_lock(732104512);
 select rpm into strict cap from navopath_meter.limits where subject='global';
 select rpm into strict usercap from navopath_meter.limits where subject in ('default',p_user::text) order by (subject='default') limit 1;
 select coalesce(sum(accepted),0),coalesce(sum(accepted) filter(where uid=p_user),0)
 into total,personal from navopath_meter.minutes where slot=m;
 pct:=100*total/cap;
 ok:=personal<usercap and pct<98 and not (p_source='scheduled' and pct>=85)
   and not (p_source='mcp' and pct>=95 and personal>=greatest(1,usercap/4));
 insert into navopath_meter.minutes as z values(m,p_user,p_source,ok::integer,(not ok)::integer)
 on conflict(slot,uid,source) do update set accepted=z.accepted+excluded.accepted, denied=z.denied+excluded.denied;
 if not ok or pct>=70 then
   cause:=case when personal>=usercap then p_user::text else 'global' end;
   insert into navopath_meter.alerts as a(slot,subject,severity)
   values(date_trunc('hour',now()),cause,case when pct>=95 then 'critical' else 'warning' end)
   on conflict(slot,subject) do update set hits=a.hits+1,last_seen=now(),
   severity=case when excluded.severity='critical' or a.hits>=9 then 'critical' else a.severity end;
 end if;
 return jsonb_build_object('ok',ok,'pressure',pct);
end $$;
revoke all on function public.navopath_admit(uuid,text,text) from public,anon,authenticated;
grant execute on function public.navopath_admit(uuid,text,text) to anon,service_role;

create function public.navopath_resource_admin(p_action text,p_actor uuid default null,p_subject text default null,p_rpm integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare data jsonb;
begin
 if p_action='limit' then
   if p_actor is null or p_subject is null or (p_subject not in ('global','default') and not exists(select from auth.users where id::text=p_subject)) then raise exception 'Invalid subject'; end if;
   insert into navopath_meter.limits values(p_subject,p_rpm) on conflict(subject) do update set rpm=excluded.rpm;
   insert into public.navopath_admin_audit_logs(actor_user_id,action,target_type,target_id,payload)
     values(p_actor,'resources.limit','rate',p_subject,jsonb_build_object('rpm',p_rpm));
 elsif p_action in ('mail','cleanup') then
   delete from navopath_meter.minutes where slot<now()-interval '8 days';
   delete from navopath_meter.alerts where slot<now()-interval '30 days';
   if p_action='cleanup' then return '{}'; end if;
   with claimed as (
     update navopath_meter.alerts set lease=now()+interval '10 minutes'
     where (slot,subject) in (select slot,subject from navopath_meter.alerts
       where slot>now()-interval '24 hours' and severity='critical' and sent is null and (lease is null or lease<now())
       order by slot limit 20 for update skip locked) returning slot,subject,hits
   ) select jsonb_build_object('items',coalesce(jsonb_agg(claimed),'[]'),'recipients',
     (select coalesce(jsonb_agg(distinct u.email order by u.email),'[]') from public.navopath_admin_users a join auth.users u on u.id=a.user_id
       where a.role in ('owner','admin') and u.email_confirmed_at is not null and u.email is not null)) into data from claimed;
   return data;
 elsif p_action='sent' then
   update navopath_meter.alerts set sent=now() where subject=p_subject and slot=to_timestamp(p_rpm) and lease>now();
   return '{}';
 elsif p_action<>'overview' then raise exception 'Invalid action'; end if;
 select jsonb_build_object('databaseBytes',pg_database_size(current_database()),
  'limits',(select jsonb_object_agg(subject,rpm) from navopath_meter.limits),
  'usage',(select coalesce(jsonb_agg(t),'[]') from (select source,sum(accepted) accepted,sum(denied) denied
   from navopath_meter.minutes where slot>now()-interval '24 hours' group by source order by source) t),
  'peak',(select coalesce(max(requests),0) from (select sum(accepted) requests from navopath_meter.minutes where slot>now()-interval '24 hours' group by slot) x),
  'current',(select coalesce(sum(accepted),0) from navopath_meter.minutes where slot=date_trunc('minute',now())),
  'alerts',(select coalesce(jsonb_agg(t),'[]') from (select slot,subject,severity,hits,last_seen,sent from navopath_meter.alerts order by last_seen desc limit 100) t),
  'accounts',(select coalesce(jsonb_agg(t),'[]') from (select uid,sum(accepted) requests,sum(denied) denied from navopath_meter.minutes where slot>now()-interval '24 hours' group by uid order by sum(denied) desc,sum(accepted) desc limit 30) t)) into data;
 return data;
end $$;
revoke all on function public.navopath_resource_admin(text,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.navopath_resource_admin(text,uuid,text,integer) to service_role;
