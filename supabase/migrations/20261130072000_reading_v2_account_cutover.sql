create schema navopath_private;
revoke all on schema navopath_private from public, anon, authenticated;

-- A private row authorizes this account to cut over. A non-null operation ID records completion.
create table navopath_private.reading_cutover (
  user_id uuid primary key references auth.users(id) on delete cascade,
  operation_id uuid
);
revoke all on navopath_private.reading_cutover from public, anon, authenticated;

create function navopath_private.lock_reading(user_id uuid)
returns void language sql set search_path = '' as $$
  select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('navopath:reading:' || user_id::text, 0));
$$;
revoke all on function navopath_private.lock_reading(uuid) from public;

create function navopath_private.guard_reading_value()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  row_user uuid;
  protocol integer;
  old_protocol integer;
  switched boolean;
begin
  if tg_op <> 'INSERT' then
    old_protocol := case
      when old.extension_key = 'official:reading' and old.key = 'library-v1' then 1
      when old.extension_key = 'v2:official:reading' and old.key = 'library-v2' then 2
    end;
  end if;
  if tg_op <> 'DELETE' then
    protocol := case
      when new.extension_key = 'official:reading' and new.key = 'library-v1' then 1
      when new.extension_key = 'v2:official:reading' and new.key = 'library-v2' then 2
    end;
  end if;
  if protocol is null and old_protocol is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.user_id, new.extension_key, new.key) is distinct from
    (old.user_id, old.extension_key, old.key) then
    raise exception 'Reading storage identity is immutable' using errcode = '55000';
  end if;
  if tg_op = 'DELETE' then
    protocol := old_protocol;
    row_user := old.user_id;
    if not exists (select from auth.users u where u.id = row_user) then return old; end if;
  else
    row_user := new.user_id;
  end if;
  perform navopath_private.lock_reading(row_user);
  select exists(select from navopath_private.reading_cutover c where c.user_id = row_user and c.operation_id is not null) into switched;
  if protocol = 1 and switched then
    raise exception 'Reading migrated; update the client to edit' using errcode = 'PT409';
  end if;
  if protocol = 2 then
    if not switched or tg_op = 'DELETE' then
      raise exception 'Reading V2 requires cutover; use revisioned storage' using errcode = '55000';
    end if;
    if new.value->'version' is distinct from '2'::jsonb
      or pg_catalog.jsonb_typeof(new.value->'command') is distinct from 'object'
      or coalesce(new.value#>>'{command,kind}', '') not in ('set', 'remove')
      or pg_catalog.jsonb_typeof(new.value#>'{command,operationId}') is distinct from 'string'
      or coalesce(new.value#>>'{command,operationId}', '') !~ '^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$'
      or (new.value#>>'{command,kind}' = 'set' and new.value#>'{command,value}' is null) then
      raise exception 'Invalid Reading V2 storage command' using errcode = '22023';
    end if;
    if (tg_op = 'INSERT' and new.value#>'{command,expectedRevision}' is distinct from 'null'::jsonb)
      or (tg_op = 'UPDATE' and new.value#>'{command,expectedRevision}' is distinct from pg_catalog.to_jsonb(old.revision::text)) then
      raise exception 'Reading V2 revision changed; refresh before editing' using errcode = '40001';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function navopath_private.guard_reading_value() from public;
create trigger guard_reading_value
before insert or update or delete on public.navopath_extension_values
for each row execute function navopath_private.guard_reading_value();

create function public.cutover_reading_v2(
  p_operation uuid, p_expected_revision bigint, p_expected_legacy jsonb, p_fingerprint text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  previous uuid;
  legacy jsonb;
  legacy_revision bigint;
  library jsonb;
begin
  if caller is null then
    raise exception 'Sign in before migrating Reading' using errcode = '42501';
  end if;
  if p_operation is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid Reading migration parameters' using errcode = '22023';
  end if;
  perform navopath_private.lock_reading(caller);
  select operation_id into previous from navopath_private.reading_cutover where user_id = caller;
  if not found then return 'not_enabled'; end if;
  if previous is not null then
    if previous = p_operation then return 'committed'; end if;
    return 'already_migrated';
  end if;
  -- A plain read avoids locking a legacy row held by a writer waiting for the advisory lock.
  select value, revision into legacy, legacy_revision
  from public.navopath_extension_values where user_id = caller and extension_key = 'official:reading' and key = 'library-v1';
  if legacy_revision is distinct from p_expected_revision or legacy is distinct from p_expected_legacy then return 'conflict'; end if;
  library := coalesce(legacy, '{"version":1,"books":[],"taskLinks":[]}'::jsonb);
  if pg_catalog.jsonb_typeof(library) <> 'object' or library->'version' is distinct from '1'::jsonb
    or pg_catalog.jsonb_typeof(library->'books') is distinct from 'array' then
    raise exception 'Reading library cannot be converted automatically' using errcode = '22023';
  end if;
  library := library || pg_catalog.jsonb_build_object('legacyFingerprint', p_fingerprint);
  update navopath_private.reading_cutover set operation_id = p_operation where user_id = caller;
  insert into public.navopath_extension_values(user_id, extension_key, key, value) values (
    caller, 'v2:official:reading', 'library-v2',
    pg_catalog.jsonb_build_object('version',2,'command',pg_catalog.jsonb_build_object(
      'kind','set','expectedRevision',null,'operationId',p_operation,'value',library)));
  return 'committed';
end;
$$;
revoke all on function public.cutover_reading_v2(uuid,bigint,jsonb,text) from public, anon;
grant execute on function public.cutover_reading_v2(uuid,bigint,jsonb,text) to authenticated;

-- Expose only the current account's migration state to compatible clients.
create function public.reading_v2_cutover_state()
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  previous uuid;
begin
  if caller is null then raise exception 'Sign in to read the migration state' using errcode = '42501'; end if;
  select operation_id into previous from navopath_private.reading_cutover where user_id = caller;
  if not found then return 'legacy'; end if;
  if previous is null then return 'eligible'; end if;
  return 'migrated';
end;
$$;
revoke all on function public.reading_v2_cutover_state() from public, anon;
grant execute on function public.reading_v2_cutover_state() to authenticated;

notify pgrst, 'reload schema';
