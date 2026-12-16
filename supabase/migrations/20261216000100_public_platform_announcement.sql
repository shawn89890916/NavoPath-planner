-- Expose only the active announcement, never the platform config table.
create or replace function public.active_navopath_announcement(p_platform text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'revision', value->>'publishedRevision',
    'zh', left(value->>'zh', 1000), 'en', left(value->>'en', 1000),
    'severity', case when value->>'severity' in ('warning','critical') then value->>'severity' else 'info' end,
    'endsAt', value->>'endsAt')
  from public.navopath_platform_config
  where key = 'global_announcement' and category = 'announcement'
    and value->'enabled' = 'true'::jsonb
    and (value->>'publishedRevision') ~ '^[0-9a-f-]{36}$'
    and p_platform in ('web', 'desktop')
    and value->'platforms' ? p_platform
    and case when nullif(value->>'startsAt','') is null then true
      when pg_input_is_valid(value->>'startsAt','timestamp with time zone') then now() >= (value->>'startsAt')::timestamptz
      else false end
    and case when nullif(value->>'endsAt','') is null then true
      when pg_input_is_valid(value->>'endsAt','timestamp with time zone') then now() < (value->>'endsAt')::timestamptz
      else false end;
$$;
revoke all on function public.active_navopath_announcement(text) from public;
grant execute on function public.active_navopath_announcement(text) to anon, authenticated;
notify pgrst, 'reload schema';