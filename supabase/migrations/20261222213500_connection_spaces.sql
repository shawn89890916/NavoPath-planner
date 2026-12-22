-- Legacy links were exclusively written against the original profile (NULL).
alter table navopath_connect.links add column workspace_id uuid references public.navopath_workspaces(id);
alter table navopath_connect.states add column workspace_id uuid references public.navopath_workspaces(id);
alter table navopath_connect.imports add column workspace_id uuid references public.navopath_workspaces(id);
alter table navopath_connect.todoist_outbound_attempts add column workspace_id uuid references public.navopath_workspaces(id);
alter table navopath_connect.todoist_outbound_attempts drop constraint todoist_outbound_attempts_pkey;
create unique index attempts_scoped on navopath_connect.todoist_outbound_attempts(uid,account,task_id,workspace_id) nulls not distinct;
alter table navopath_connect.imports drop constraint imports_pkey;
create unique index imports_scoped on navopath_connect.imports(uid,provider,account,external_id,workspace_id) nulls not distinct;
update navopath_connect.links set paused=true,problem='duplicate_account',next_check=null,lease=null,lease_until=null,generation=gen_random_uuid()
 where provider='todoist' and account in (select account from navopath_connect.links where provider='todoist' group by account having count(*)>1);
create unique index todoist_one_owner on navopath_connect.links(account)
 where provider='todoist' and problem is distinct from 'duplicate_account';

create function navopath_connect.space_data(owner_id uuid, space_id uuid, lock_row boolean default false)
returns jsonb language plpgsql set search_path='' as $$
declare result jsonb;
begin
 if space_id is null then
   if lock_row then select data into strict result from public.dayflow_profiles where user_id=owner_id for update;
   else select data into strict result from public.dayflow_profiles where user_id=owner_id; end if;
 else
   if lock_row then select data into strict result from public.navopath_workspaces where user_id=owner_id and id=space_id for update;
   else select data into strict result from public.navopath_workspaces where user_id=owner_id and id=space_id; end if;
 end if;
 return result;
end $$;
revoke all on function navopath_connect.space_data(uuid,uuid,boolean) from public,anon,authenticated;


create or replace function public.navopath_connect_v1(gateway_key text, op text, args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
 u uuid; p text; l navopath_connect.links; a jsonb; added jsonb := '[]'; projects jsonb;
begin
 if not exists (select 1 from navopath_connect.gateway where digest=encode(sha256(convert_to(gateway_key,'utf8')),'hex')) then
   raise exception 'Forbidden' using errcode='PT403';
 end if;
 u := (args->>'uid')::uuid; p := args->>'provider';
 if op='list' then
   return jsonb_build_object('links',(select coalesce(jsonb_agg(jsonb_build_object('provider',provider,'account',account,'scope',scope,'project',project,'lastOk',last_ok,'problem',problem)), '[]') from navopath_connect.links where uid=u),
    'projects',(select coalesce(jsonb_agg(jsonb_build_object('id',x->>'id','title',coalesce(x->>'title',x->>'name'))),'[]') from jsonb_array_elements(navopath_connect.space_data(u,(args->>'workspaceId')::uuid)->'projects') x));
 elsif op='rotate' then
   insert into navopath_connect.links(uid,provider,digest,account,project) values(u,'webhook',args->>'digest','Webhook',nullif(args->>'project',''))
   on conflict(uid,provider) do update set digest=excluded.digest,project=excluded.project,generation=gen_random_uuid();
 elsif op='disconnect' then
   delete from navopath_connect.states where uid=u and provider=p;
   delete from navopath_connect.links where uid=u and provider=p;
 elsif op='hook' then
   update navopath_connect.links set hits=case when bucket=date_trunc('minute',now()) then hits+1 else 1 end,bucket=date_trunc('minute',now())
    where provider='webhook' and digest=args->>'digest' returning * into l;
   if not found then return null; end if;
   if l.hits>30 then return '{"limited":true}'; end if;
   return to_jsonb(l);
 elsif op='begin' then
   delete from navopath_connect.states where expires<now() or (uid=u and provider=p);
   insert into navopath_connect.states(digest,uid,provider) values(args->>'digest',u,p);
 elsif op='authorize' then
   delete from navopath_connect.states where digest=args->>'digest' and provider=p and expires>now() returning uid into u;
   if not found then raise exception 'Invalid state'; end if;
   insert into navopath_connect.links(uid,provider,credential,account) values(u,p,args->>'credential',args->>'account')
   on conflict(uid,provider) do update set credential=excluded.credential, account=excluded.account,
    scope=null,project=null,next_check=null,problem=null,last_ok=null,generation=gen_random_uuid();
 elsif op='check' then
   return (select to_jsonb(s) from navopath_connect.states s where digest=args->>'digest' and provider=p and expires>now());
 elsif op='get' then
   return (select to_jsonb(c) from navopath_connect.links c where uid=u and provider=p);
 elsif op='due' then
   with due as (select generation from navopath_connect.links where next_check<=now() and provider=args->>'provider' order by next_check limit 8 for update skip locked),
   claimed as (update navopath_connect.links c set next_check=now()+interval '15 minutes' from due where c.generation=due.generation returning c.*)
   select coalesce(jsonb_agg(to_jsonb(claimed)),'[]') into a from claimed;
   return a;
 else
   select * into strict l from navopath_connect.links where uid=u and provider=p and generation=(args->>'generation')::uuid for update;
   if op='token' then
     update navopath_connect.links set credential=args->>'credential' where uid=u and provider=p;
   elsif op='error' then
     update navopath_connect.links set problem='refresh' where uid=u and provider=p;
   elsif op='import' then
     projects:=navopath_connect.space_data(u,l.workspace_id,true)->'projects';
     if args ? 'scope' then
       l.scope:=args->>'scope'; l.project:=nullif(args->>'project','');
     end if;
     if l.project is not null and not exists(select from jsonb_array_elements(projects) x where x->>'id'=l.project) then raise exception 'Invalid project'; end if;
     for a in select value from jsonb_array_elements(args->'items') loop
       insert into navopath_connect.imports(uid,provider,account,external_id,task_id,baseline,workspace_id) values(u,p,l.account,a->>'externalId',a->'task'->>'id',null,l.workspace_id) on conflict do nothing;
       if found then
         added:=added||jsonb_build_array((a->'task')||case when l.project is null then '{}'::jsonb else jsonb_build_object('projectId',l.project) end);
       end if;
     end loop;
     if jsonb_array_length(added)>0 then
     if l.workspace_id is null then
       update public.dayflow_profiles set data=jsonb_set(data,'{tasks}',coalesce(data->'tasks','[]')||added), revision=revision+1,updated_at=now() where user_id=u;
     else
       update public.navopath_workspaces set data=jsonb_set(data,'{tasks}',coalesce(data->'tasks','[]')||added), revision=revision+1,updated_at=now() where user_id=u and id=l.workspace_id;
     end if;
     end if;
     update navopath_connect.links set last_ok=now(),problem=null,scope=l.scope,project=l.project,
       next_check=case when p<>'webhook' then now()+interval '15 minutes' end where uid=u and provider=p;
     return jsonb_build_object('added',jsonb_array_length(added));
   else raise exception 'Invalid command';
   end if;
 end if;
 return '{"ok":true}';
end $$;

create or replace function public.navopath_connect_v2(gateway_key text, op text, args jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 ws uuid; u uuid; p text; l navopath_connect.links; r jsonb; a jsonb; w boolean; current_data jsonb; new_tasks jsonb; touched int:=0;
begin
 if not exists(select from navopath_connect.gateway where digest=encode(sha256(convert_to(gateway_key,'utf8')),'hex')) then
   raise exception 'Forbidden' using errcode='PT403';
 end if;
 u:=(args->>'uid')::uuid; p:=args->>'provider';
 ws:=(args->>'workspaceId')::uuid;
 if op in ('begin','rotate','bind','list','get','disconnect','pause') then
   if ws is not null and not exists(select from public.navopath_workspaces where user_id=u and id=ws) then raise exception 'Invalid workspace'; end if;
   if op<>'list' then perform 1 from navopath_connect.links where uid=u and provider=p for update; end if;
   if op='begin' and exists(select from navopath_connect.links where uid=u and provider=p and problem='duplicate_account') and coalesce(args->>'resolveDuplicate','') <> 'true' then raise exception 'Confirmation required'; end if;
   if op<>'list' and exists(select from navopath_connect.links where uid=u and provider=p and workspace_id is distinct from ws) then raise exception 'Connected elsewhere'; end if;
 end if;
 if op='rotate' and p='webhook' then
   r:=public.navopath_connect_v1(gateway_key,op,args);
   update navopath_connect.links set workspace_id=ws where uid=u and provider=p;
   return r;
 elsif op='list' then
   r:=public.navopath_connect_v1(gateway_key,op,args);
   r:=r||jsonb_build_object('workspaceId',ws,'workspaceTitle',(select icon||' '||title from public.navopath_workspaces where user_id=u and id=ws));
   return jsonb_set(r,'{links}',(select coalesce(jsonb_agg(x||jsonb_build_object(
    'workspaceId',c.workspace_id,'workspaceTitle',(select title from public.navopath_workspaces where id=c.workspace_id and user_id=u),'rule',c.rule,'writable',c.writable,'paused',c.paused,'conflicts',c.conflicts,'summary',c.summary,'nextCheck',c.next_check)),'[]')
    from jsonb_array_elements(r->'links') x join navopath_connect.links c on c.uid=u and c.provider=x->>'provider'));
 elsif op='begin' then
   r:=public.navopath_connect_v1(gateway_key,op,args);
   update navopath_connect.states set workspace_id=ws,request_write=p='todoist' and coalesce((args->>'write')::boolean,false) where digest=args->>'digest';
   return r;
 elsif op='authorize' then
   select uid,request_write,workspace_id into strict u,w,ws from navopath_connect.states where digest=args->>'digest' and provider=p and expires>now() for update;
   if exists(select from navopath_connect.links where uid=u and provider=p and workspace_id is distinct from ws) then raise exception 'Workspace changed'; end if;
   if p='todoist' then
     perform pg_advisory_xact_lock(hashtextextended('todoist:'||(args->>'account'),0));
     if exists(select from navopath_connect.links where provider=p and account=args->>'account' and uid<>u and problem is distinct from 'duplicate_account') then raise exception 'Already connected'; end if;
     if exists(select from navopath_connect.links where uid=u and provider=p and account=args->>'account' and problem='duplicate_account') then
       delete from navopath_connect.links where provider=p and account=args->>'account' and uid<>u and problem='duplicate_account';
     elsif exists(select from navopath_connect.links where provider=p and account=args->>'account' and problem='duplicate_account') then raise exception 'Reauthorize original connection'; end if;
   end if;
   r:=public.navopath_connect_v1(gateway_key,op,args);
   update navopath_connect.links set workspace_id=ws,writable=w and coalesce((args->>'granted')::boolean,false),rule='{}',summary='{}',conflicts='[]',paused=false,lease=null,lease_until=null where uid=u and provider=p;
   return r;
 elsif op='bind' and p in ('github','linear','notion') then
   insert into navopath_connect.links(uid,provider,credential,account,workspace_id) values(u,p,args->>'credential',args->>'account',ws)
   on conflict(uid,provider) do update set credential=excluded.credential,account=excluded.account,generation=gen_random_uuid(),
    scope=null,project=null,next_check=null,last_ok=null,problem=null,rule='{}',summary='{}',conflicts='[]',paused=false,lease=null,lease_until=null;
   return '{"ok":true}';
 elsif op='pause' and p<>'webhook' then
   if exists(select from navopath_connect.links where uid=u and provider=p and problem='duplicate_account') then raise exception 'Reauthorize'; end if;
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
      from jsonb_array_elements(navopath_connect.space_data(u,l.workspace_id)->'tasks') task
    ) t on t.id=m.task_id where m.uid=u and m.provider=p and m.account=l.account and m.workspace_id is not distinct from l.workspace_id;
   return to_jsonb(l)||jsonb_build_object('mapping',r,'unresolved',(
     select coalesce(jsonb_agg(attempts.baseline),'[]') from navopath_connect.todoist_outbound_attempts attempts
     where p='todoist' and attempts.uid=u and attempts.account=l.account and attempts.workspace_id is not distinct from l.workspace_id
     and not exists(select from navopath_connect.imports m where m.uid=u and m.provider=p and m.account=l.account and m.workspace_id is not distinct from l.workspace_id and m.task_id=attempts.task_id)
   ));
 elsif op in ('finish','release','guard','saveToken') then
   select * into strict l from navopath_connect.links where uid=u and provider=p and generation=(args->>'generation')::uuid and lease=(args->>'lease')::uuid and lease_until>now() and not paused for update;
   if op='guard' then
     if not l.writable or not coalesce((l.rule->>'write')::boolean,false) then raise exception 'Write disabled'; end if;
     if not exists(select from jsonb_array_elements(navopath_connect.space_data(u,l.workspace_id)->'tasks') t
       where t->>'id'=args->>'taskId' and args->'before'=jsonb_build_object('title',t->>'title','dueDate',nullif(t->>'dueDate',''),'completed',coalesce((t->>'completed')::boolean,false))) then raise exception 'Task changed'; end if;
     return '{"ok":true}';
   end if;
   if op='saveToken' then return public.navopath_connect_v1(gateway_key,'token',args); end if;
   if op='release' then
     update navopath_connect.links set lease=null,lease_until=null,problem=coalesce(args->>'problem',problem) where uid=u and provider=p;
     return '{"ok":true}';
   end if;
   if coalesce((args->'rule'->>'write')::boolean,false) and (not l.writable or p<>'todoist') then raise exception 'Read-only grant'; end if;
   current_data:=navopath_connect.space_data(u,l.workspace_id,true);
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
     if l.workspace_id is null then
     update public.dayflow_profiles set data=jsonb_set(data,'{tasks}',new_tasks),revision=revision+1,updated_at=now() where user_id=u;
     else
       update public.navopath_workspaces set data=jsonb_set(data,'{tasks}',new_tasks),revision=revision+1,updated_at=now() where user_id=u and id=l.workspace_id;
     end if;
     touched:=jsonb_array_length(args->'updates');
   end if;
   r:=public.navopath_connect_v1(gateway_key,'import',args);
   update navopath_connect.imports m set baseline=x->'base' from jsonb_array_elements(args->'bases') x
    where m.uid=u and m.provider=p and m.account=l.account and m.workspace_id is not distinct from l.workspace_id and m.external_id=x->>'key' and m.baseline is distinct from x->'base';
   r:=r||jsonb_build_object('updated',touched,'written',args->'written','blocked',args->'blocked','conflictCount',jsonb_array_length(args->'conflicts'));
   update navopath_connect.links set rule=coalesce(args->'rule',rule),summary=r,conflicts=args->'conflicts',lease=null,lease_until=null,
    generation=case when args ? 'scope' then gen_random_uuid() else generation end where uid=u and provider=p;
   return r;
 end if;
 return public.navopath_connect_v1(gateway_key,op,args);
end $$;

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
