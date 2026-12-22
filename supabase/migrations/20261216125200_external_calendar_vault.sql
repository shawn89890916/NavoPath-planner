-- The Edge Function still prefers an existing environment key.
do $$
begin
 if not exists(select from vault.secrets where name='navopath_ics_url_key') then
   perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'navopath_ics_url_key');
 end if;
end $$;
create function public.navopath_ics_url_key() returns text
language sql security definer set search_path='' as $$
 select decrypted_secret from vault.decrypted_secrets where name='navopath_ics_url_key'
$$;
revoke all on function public.navopath_ics_url_key() from public,anon,authenticated;
grant execute on function public.navopath_ics_url_key() to service_role;
