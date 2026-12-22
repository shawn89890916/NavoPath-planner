create table public.navopath_workspaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 64),
  icon text not null default '📁' check (char_length(icon) between 1 and 20),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  revision bigint not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index navopath_workspaces_owner on public.navopath_workspaces(user_id, created_at);
alter table public.navopath_workspaces enable row level security;
revoke all on public.navopath_workspaces from public, anon, authenticated;
grant select, insert(id,title,icon,data,settings), update(title,icon,data,settings) on public.navopath_workspaces to authenticated;
create policy workspace_owner on public.navopath_workspaces for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create function public.navopath_workspace_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.navopath_workspace_revision() from public, anon, authenticated;
create trigger navopath_workspace_revision before update on public.navopath_workspaces
for each row execute function public.navopath_workspace_revision();
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime' and not puballtables) then
    alter publication supabase_realtime add table public.navopath_workspaces;
  end if;
end $$;

alter table public.navopath_agent_runs add column workspace_id uuid references public.navopath_workspaces(id) on delete cascade;
create index navopath_runs_by_space on public.navopath_agent_runs(user_id,workspace_id,created_at);
CREATE OR REPLACE FUNCTION public.apply_navopath_workspace_run(workspace uuid, expected_revision bigint, next_data jsonb, next_settings jsonb, target_run_id uuid, next_status text, next_integration_commands jsonb, next_command_log jsonb, next_inverse_commands jsonb, next_undo_expires_at timestamp with time zone)
 RETURNS TABLE(data jsonb, settings jsonb, revision bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare current_user_id uuid := auth.uid();
begin
  if current_user_id is null then raise exception 'Authentication required'; end if;
  if next_status not in ('applied','pending_confirmation','undone') then raise exception 'Invalid Agent status'; end if;
  if pg_column_size(next_data)>6000000 or pg_column_size(next_settings)>500000 then raise exception 'Profile payload is too large'; end if;
  update public.navopath_workspaces w set data=next_data,settings=next_settings
    where w.user_id=current_user_id and w.id=workspace and w.revision=expected_revision
    returning w.data,w.settings,w.revision into data,settings,revision;
  if not found then raise exception 'PROFILE_REVISION_CONFLICT'; end if;
  if jsonb_array_length(coalesce(next_integration_commands,'[]'::jsonb)) <> 0 then raise exception 'Integration outside workspace'; end if;
  update public.navopath_agent_runs set status=next_status,command_log=coalesce(next_command_log,'[]'::jsonb),pending_commands=case when next_status='pending_confirmation' then pending_commands else '[]'::jsonb end,inverse_commands=coalesce(next_inverse_commands,'[]'::jsonb),applied_revision=revision,undo_expires_at=next_undo_expires_at,updated_at=now()
  where id=target_run_id and user_id=current_user_id and workspace_id=workspace;
  if not found then raise exception 'Agent run not found'; end if;
  return next;
end;
$function$;
revoke all on function public.apply_navopath_workspace_run(uuid,bigint,jsonb,jsonb,uuid,text,jsonb,jsonb,jsonb,timestamptz) from public, anon;
grant execute on function public.apply_navopath_workspace_run(uuid,bigint,jsonb,jsonb,uuid,text,jsonb,jsonb,jsonb,timestamptz) to authenticated;
