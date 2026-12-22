-- Keep existing imports append-only until a fresh grant and a confirmed rule.
alter table navopath_connect.links
 drop constraint links_provider_check,
 add constraint links_provider_check check(provider in ('todoist','feishu','webhook','github','linear','notion')),
 add column rule jsonb not null default '{}',
 add column writable boolean not null default false,
 add column paused boolean not null default false,
 add column conflicts jsonb not null default '[]',
 add column summary jsonb not null default '{}',
 add column lease uuid,
 add column lease_until timestamptz;
alter table navopath_connect.imports add column baseline jsonb;
alter table navopath_connect.states add column request_write boolean not null default false;
create index connection_next_run on navopath_connect.links(provider,next_check) where next_check is not null;

create function public.navopath_connect_v2(gateway_key text, op text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid; p text; l navopath_connect.links; r jsonb; a jsonb; w boolean; current_data jsonb; new_tasks jsonb; touched int:=0;
begin
 if not exists(select from navopath_connect.gateway where digest=encode(sha256(convert_to(gateway_key,'utf8')),'hex')) then
   raise exception 'Forbidden' using errcode='PT403';
 end if;
 u:=(args->>'uid')::uuid; p:=args->>'provider';
 if op='list' then
   r:=public.navopath_connect_v1(gateway_key,op,args);
   return jsonb_set(r,'{links}',(select coalesce(jsonb_agg(x||jsonb_build_object(
    'rule',c.rule,'writable',c.writable,'paused',c.paused,'conflicts',c.conflicts,'summary',c.summary,'nextCheck',c.next_check)),'[]')
    from jsonb_array_elements(r->'links') x join navopath_connect.links c on c.uid=u and c.provider=x->>'provider'));
 elsif op='begin' then
   r:=public.navopath_connect_v1(gateway_key,op,args);
   update navopath_connect.states set request_write=p='todoist' and coalesce((args->>'write')::boolean,false) where digest=args->>'digest';
   return r;
 elsif op='authorize' then
   select uid,request_write into strict u,w from navopath_connect.states where digest=args->>'digest' and provider=p and expires>now() for update;
   r:=public.navopath_connect_v1(gateway_key,op,args);
   update navopath_connect.links set writable=w and coalesce((args->>'granted')::boolean,false),rule='{}',summary='{}',conflicts='[]',paused=false,lease=null,lease_until=null where uid=u and provider=p;
   return r;
 elsif op='bind' and p in ('github','linear','notion') then
   insert into navopath_connect.links(uid,provider,credential,account) values(u,p,args->>'credential',args->>'account')
   on conflict(uid,provider) do update set credential=excluded.credential,account=excluded.account,generation=gen_random_uuid(),
    scope=null,project=null,next_check=null,last_ok=null,problem=null,rule='{}',summary='{}',conflicts='[]',paused=false,lease=null,lease_until=null;
   return '{"ok":true}';
 elsif op='pause' and p<>'webhook' then
   update navopath_connect.links set paused=(args->>'paused')::boolean,
    next_check=case when not (args->>'paused')::boolean and scope is not null then now() end,
    generation=gen_random_uuid(),lease=null,lease_until=null where uid=u and provider=p;
   return '{"ok":true}';
 elsif op='claim' then
   update navopath_connect.links set lease=gen_random_uuid(),lease_until=now()+interval '2 minutes'
    where uid=u and provider=p and generation=(args->>'generation')::uuid and not paused and (lease_until is null or lease_until<now()) returning * into l;
   if not found then return null; end if;
   select coalesce(jsonb_agg(jsonb_build_object('key',m.external_id,'taskId',m.task_id,'base',m.baseline,'local',t.fields)),'[]') into r
    from navopath_connect.imports m left join (
     select task->>'id' as id,jsonb_build_object('title',task->>'title','dueDate',nullif(task->>'dueDate',''),'completed',coalesce((task->>'completed')::boolean,false)) fields
      from public.dayflow_profiles d,jsonb_array_elements(d.data->'tasks') task where d.user_id=u
    ) t on t.id=m.task_id where m.uid=u and m.provider=p and m.account=l.account;
   return to_jsonb(l)||jsonb_build_object('mapping',r);
 elsif op in ('finish','release','guard','saveToken') then
   select * into strict l from navopath_connect.links where uid=u and provider=p and generation=(args->>'generation')::uuid and lease=(args->>'lease')::uuid and lease_until>now() and not paused for update;
   if op='guard' then
     if not l.writable or not coalesce((l.rule->>'write')::boolean,false) then raise exception 'Write disabled'; end if;
     if not exists(select from public.dayflow_profiles d,jsonb_array_elements(d.data->'tasks') t
       where d.user_id=u and t->>'id'=args->>'taskId' and args->'before'=jsonb_build_object('title',t->>'title','dueDate',nullif(t->>'dueDate',''),'completed',coalesce((t->>'completed')::boolean,false))) then raise exception 'Task changed'; end if;
     return '{"ok":true}';
   end if;
   if op='saveToken' then return public.navopath_connect_v1(gateway_key,'token',args); end if;
   if op='release' then
     update navopath_connect.links set lease=null,lease_until=null,problem=coalesce(args->>'problem',problem) where uid=u and provider=p;
     return '{"ok":true}';
   end if;
   if coalesce((args->'rule'->>'write')::boolean,false) and (not l.writable or p<>'todoist') then raise exception 'Read-only grant'; end if;
   select data into strict current_data from public.dayflow_profiles where user_id=u for update;
   if jsonb_array_length(coalesce(args->'updates','[]'))>0 then
     -- A concurrent planner edit must never be replaced by a stale remote snapshot.
     if exists(select from jsonb_array_elements(args->'updates') x left join jsonb_array_elements(current_data->'tasks') t on t->>'id'=x->>'taskId'
       where t is null or x->'before' is distinct from jsonb_build_object('title',t->>'title','dueDate',nullif(t->>'dueDate',''),'completed',coalesce((t->>'completed')::boolean,false)))
       then raise exception 'Workspace changed' using errcode='PT409'; end if;
     select jsonb_agg(case when x is null then t else
       (t-'dueDate'-'completedAt')||jsonb_strip_nulls(x->'after')||jsonb_build_object('updatedAt',now())||
       case when (x->'after'->>'completed')::boolean then jsonb_build_object('completedAt',coalesce(t->>'completedAt',now()::text)) else '{}'::jsonb end end order by n)
       into new_tasks from jsonb_array_elements(current_data->'tasks') with ordinality as tasks(t,n)
       left join jsonb_array_elements(args->'updates') x on x->>'taskId'=t->>'id';
     update public.dayflow_profiles set data=jsonb_set(data,'{tasks}',new_tasks),revision=revision+1,updated_at=now() where user_id=u;
     touched:=jsonb_array_length(args->'updates');
   end if;
   r:=public.navopath_connect_v1(gateway_key,'import',args);
   update navopath_connect.imports m set baseline=x->'base' from jsonb_array_elements(args->'bases') x
    where m.uid=u and m.provider=p and m.account=l.account and m.external_id=x->>'key' and m.baseline is distinct from x->'base';
   r:=r||jsonb_build_object('updated',touched,'written',args->'written','blocked',args->'blocked','conflictCount',jsonb_array_length(args->'conflicts'));
   update navopath_connect.links set rule=coalesce(args->'rule',rule),summary=r,conflicts=args->'conflicts',lease=null,lease_until=null,
    generation=case when args ? 'scope' then gen_random_uuid() else generation end where uid=u and provider=p;
   return r;
 end if;
 return public.navopath_connect_v1(gateway_key,op,args);
end $$;
revoke all on function public.navopath_connect_v2(text,text,jsonb) from public,authenticated;
grant execute on function public.navopath_connect_v2(text,text,jsonb) to anon;
