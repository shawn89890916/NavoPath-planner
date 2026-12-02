-- Lightweight RPC variants returning only the new revision (and pair_id)
-- so cloud saves do not echo the full JSONB payload back as Supabase Egress.
create or replace function public.save_dayflow_profile_ack(
  expected_revision bigint,
  next_data jsonb,
  next_settings jsonb
)
returns table(revision bigint)
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  return query
    update public.dayflow_profiles p
      set data = next_data,
          settings = next_settings,
          revision = p.revision + 1,
          updated_at = now()
      where p.user_id = auth.uid()
        and p.revision = expected_revision
      returning p.revision;

  if not found then
    raise exception 'PROFILE_REVISION_CONFLICT' using errcode = 'PT409';
  end if;
end;
$$;

revoke all on function public.save_dayflow_profile_ack(bigint, jsonb, jsonb) from public;
grant execute on function public.save_dayflow_profile_ack(bigint, jsonb, jsonb) to authenticated;

create or replace function public.save_dayflow_profile_as_service_ack(
  target_user_id uuid,
  expected_revision bigint,
  next_data jsonb,
  next_settings jsonb
)
returns table(revision bigint)
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required';
  end if;

  return query
    update public.dayflow_profiles p
      set data = next_data,
          settings = next_settings,
          revision = p.revision + 1,
          updated_at = now()
      where p.user_id = target_user_id and p.revision = expected_revision
      returning p.revision;

  if not found then
    raise exception 'PROFILE_REVISION_CONFLICT' using errcode = 'PT409';
  end if;
end;
$$;

revoke all on function public.save_dayflow_profile_as_service_ack(uuid, bigint, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_dayflow_profile_as_service_ack(uuid, bigint, jsonb, jsonb) to service_role;

create or replace function public.save_navopath_sp_sync_state_ack(
  target_user_id uuid,
  expected_revision bigint,
  next_state jsonb
)
returns table(pair_id uuid, revision bigint)
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required';
  end if;
  if octet_length(next_state::text) > 10485760 then
    raise exception 'Sync state exceeds 10 MB';
  end if;

  return query
    update public.navopath_sp_sync_state s
      set state = next_state,
          revision = s.revision + 1,
          updated_at = now()
      where s.user_id = target_user_id
        and s.revision = expected_revision
      returning s.pair_id, s.revision;
end;
$$;

revoke all on function public.save_navopath_sp_sync_state_ack(uuid, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.save_navopath_sp_sync_state_ack(uuid, bigint, jsonb) to service_role;

notify pgrst, 'reload schema';
