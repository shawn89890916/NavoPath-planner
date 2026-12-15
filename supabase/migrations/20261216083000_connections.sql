-- No client grants on secrets, links or deduplication records.
create schema if not exists navopath_connect;
revoke all on schema navopath_connect from public, anon, authenticated;
create table navopath_connect.gateway (digest text primary key);
create table navopath_connect.links (
  uid uuid references auth.users on delete cascade,
  provider text check(provider in ('webhook','todoist','feishu')),
  generation uuid default gen_random_uuid() not null,
  digest text unique, credential text, account text, scope text, project text,
  last_ok timestamptz, problem text, next_check timestamptz,
  bucket timestamptz, hits int default 0,
  primary key(uid,provider)
);
create table navopath_connect.states (
  digest text primary key, uid uuid references auth.users on delete cascade,
  provider text not null, expires timestamptz default now()+interval '10 minutes'
);
create table navopath_connect.imports (
  uid uuid references auth.users on delete cascade, provider text, account text, external_id text, task_id text,
  primary key(uid,provider,account,external_id)
);
-- A dedicated, high-entropy Worker credential is provisioned separately.
-- Only accept a narrowly scoped set of commands, never arbitrary table/column names.
create function public.navopath_connect_v1(gateway_key text, op text, args jsonb)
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
    'projects',(select coalesce(jsonb_agg(jsonb_build_object('id',x->>'id','title',coalesce(x->>'title',x->>'name'))),'[]') from public.dayflow_profiles d, jsonb_array_elements(d.data->'projects') x where d.user_id=u));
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
     select data->'projects' into strict projects from public.dayflow_profiles where user_id=u for update;
     if args ? 'scope' then
       l.scope:=args->>'scope'; l.project:=nullif(args->>'project','');
     end if;
     if l.project is not null and not exists(select from jsonb_array_elements(projects) x where x->>'id'=l.project) then raise exception 'Invalid project'; end if;
     for a in select value from jsonb_array_elements(args->'items') loop
       insert into navopath_connect.imports values(u,p,l.account,a->>'externalId',a->'task'->>'id') on conflict do nothing;
       if found then
         added:=added||jsonb_build_array((a->'task')||case when l.project is null then '{}'::jsonb else jsonb_build_object('projectId',l.project) end);
       end if;
     end loop;
     if jsonb_array_length(added)>0 then
       update public.dayflow_profiles set data=jsonb_set(data,'{tasks}',coalesce(data->'tasks','[]')||added), revision=revision+1,updated_at=now() where user_id=u;
     end if;
     update navopath_connect.links set last_ok=now(),problem=null,scope=l.scope,project=l.project,
       next_check=case when p<>'webhook' then now()+interval '15 minutes' end where uid=u and provider=p;
     return jsonb_build_object('added',jsonb_array_length(added));
   else raise exception 'Invalid command';
   end if;
 end if;
 return '{"ok":true}';
end $$;
revoke all on function public.navopath_connect_v1(text,text,jsonb) from public, authenticated;
grant execute on function public.navopath_connect_v1(text,text,jsonb) to anon;
