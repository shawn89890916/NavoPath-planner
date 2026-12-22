-- Explicit, per-task Todoist export. Keep the existing connector and sync RPC intact.
create table navopath_connect.todoist_outbound_attempts (
  uid uuid references auth.users on delete cascade,
  account text not null,
  task_id text not null,
  snapshot text not null,
  started_at timestamptz not null default now(),
  primary key(uid,account,task_id)
);
revoke all on navopath_connect.todoist_outbound_attempts from public,anon,authenticated;
create function public.navopath_todoist_outbound(gateway_key text, op text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid; l navopath_connect.links; selection jsonb; remote_id text; attempt navopath_connect.todoist_outbound_attempts;
begin
 if not exists(select from navopath_connect.gateway where digest=encode(sha256(convert_to(gateway_key,'utf8')),'hex')) then
   raise exception 'Forbidden' using errcode='PT403';
 end if;
 u:=(args->>'uid')::uuid;
 select * into strict l from navopath_connect.links where uid=u and provider='todoist'
   and generation=(args->>'generation')::uuid and lease=(args->>'lease')::uuid
   and lease_until>now() and not paused for update;
 if not l.writable or not coalesce((l.rule->>'write')::boolean,false) or l.scope is null then
   raise exception 'Write disabled' using errcode='PT403';
 end if;
 if op in ('preview','reserve') then
   select coalesce(jsonb_agg(fields order by ord), '[]') into selection from (
     select n as ord,jsonb_build_object('id',t->>'id','title',t->>'title','dueDate',nullif(t->>'dueDate','')) as fields
     from public.dayflow_profiles d,
       jsonb_array_elements(coalesce(d.data->'tasks','[]')) with ordinality as tasks(t,n)
     where d.user_id=u and coalesce(t->>'id','') <> '' and length(t->>'id')<=240
       and nullif(btrim(t->>'title'),'') is not null and length(t->>'title')<=300
       and coalesce(t->>'completed','false')='false' and coalesce(t->>'archived','false')='false'
       and (nullif(t->>'dueDate','') is not null or l.scope='all')
       and (op='preview' or t->>'id'=args->>'taskId')
       and not exists (select from navopath_connect.imports m where m.uid=u and m.task_id=t->>'id')
     order by n limit 100
   ) q;
   if op='preview' then return selection; end if;
   if selection->0 is null or coalesce(args->>'snapshot','') !~ '^[a-f0-9]{64}$'
       or selection->0 is distinct from args->'expected' then
     return '{"reservation":"changed"}';
   end if;
   insert into navopath_connect.todoist_outbound_attempts(uid,account,task_id,snapshot)
     values(u,l.account,args->>'taskId',args->>'snapshot') on conflict do nothing;
   select * into strict attempt from navopath_connect.todoist_outbound_attempts
     where uid=u and account=l.account and task_id=args->>'taskId';
   if attempt.snapshot<>args->>'snapshot' then return '{"reservation":"changed"}'; end if;
   return jsonb_build_object('reservation','ok','allowCreate',attempt.started_at > now()-interval '13 days');
 elsif op='link' then
   remote_id:=args->>'externalId';
   if coalesce(remote_id,'') !~ '^[A-Za-z0-9_-]{1,240}$'
     or coalesce(args->>'taskId','') = '' or args->'base' is null
     or not exists(select from navopath_connect.todoist_outbound_attempts where uid=u
       and account=l.account and task_id=args->>'taskId' and snapshot=args->>'snapshot') then
     raise exception 'Invalid mapping';
   end if;
   if exists(select from navopath_connect.imports where uid=u and provider='todoist'
     and account=l.account and (task_id=args->>'taskId' or external_id=args->>'key')) then
     return jsonb_build_object('linked',exists(select from navopath_connect.imports where uid=u and provider='todoist'
       and account=l.account and task_id=args->>'taskId' and external_id=args->>'key'));
   end if;
   insert into navopath_connect.imports(uid,provider,account,external_id,task_id,baseline)
    values(u,'todoist',l.account,args->>'key',args->>'taskId',args->'base');
   return '{"linked":true}';
 end if;
 raise exception 'Invalid operation';
end $$;
revoke all on function public.navopath_todoist_outbound(text,text,jsonb) from public,authenticated;
grant execute on function public.navopath_todoist_outbound(text,text,jsonb) to anon;
