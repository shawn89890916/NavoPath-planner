CREATE OR REPLACE FUNCTION public.resolve_ai_managed_chat_limit(p_user_id uuid, p_default_limit integer)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    (select weekly_limit from public.ai_managed_quota_overrides
     where user_id = p_user_id and (auth.role() = 'service_role' or auth.uid() = p_user_id) and (expires_at is null or expires_at > now())),
    (select case when value->>'limit' ~ '^([0-9]{1,4}|10000)$' then (value->>'limit')::integer end
     from public.navopath_platform_config where key = 'ai_managed_weekly_limit' and updated_by is not null),
    greatest(0, coalesce(p_default_limit, 35)));
$function$;

CREATE OR REPLACE FUNCTION public.get_ai_managed_chat_quota(p_user_id uuid, p_week_start date, p_limit integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
select jsonb_build_object('allowed',n < effective_limit,'used',n,'limit',effective_limit,'remaining',greatest(0,effective_limit - n))
from (select coalesce((select chat_count from public.ai_managed_usage where user_id=p_user_id and week_start=p_week_start),0) as n, public.resolve_ai_managed_chat_limit(p_user_id,p_limit) as effective_limit) counts;
$function$;

CREATE OR REPLACE FUNCTION public.consume_ai_managed_chat_quota(p_user_id uuid, p_week_start date, p_limit integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n integer;
        effective_limit integer;
begin
  if p_limit is null or p_limit < 1 then raise exception 'Invalid quota limit'; end if;
  effective_limit := public.resolve_ai_managed_chat_limit(p_user_id, p_limit);
  if effective_limit = 0 then return public.get_ai_managed_chat_quota(p_user_id,p_week_start,p_limit); end if;
  insert into public.ai_managed_usage as u (user_id,week_start,chat_count) values (p_user_id,p_week_start,1)
  on conflict (user_id,week_start) do update set chat_count=u.chat_count+1,updated_at=now() where u.chat_count<effective_limit returning chat_count into n;
  if not found then return public.get_ai_managed_chat_quota(p_user_id,p_week_start,p_limit); end if;
  return jsonb_build_object('allowed',true,'used',n,'limit',effective_limit,'remaining',effective_limit-n);
end;
$function$;

CREATE OR REPLACE FUNCTION public.navopath_admin_write(p_actor uuid, p_email text, p_action text, p_type text, p_id text, p_values jsonb, p_audit jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (p_action in ('users.set_ai_quota_override','users.reset_ai_usage')
      or (p_action='ops.upsert_config' and (p_id='ai_managed_weekly_limit' or p_values->>'category'='ai_quota')))
    and not exists(select from public.navopath_admin_users where user_id=p_actor and role='owner')
  then raise exception 'Owner authorization required' using errcode='PT403'; end if;
  case p_action
    when 'users.set_ai_quota_override' then
      if p_values->'weekly_limit' = 'null'::jsonb then
        delete from public.ai_managed_quota_overrides where user_id = p_id::uuid;
      else
        insert into public.ai_managed_quota_overrides(user_id,weekly_limit,expires_at,reason,updated_by)
          values (p_id::uuid,(p_values->>'weekly_limit')::integer,(p_values->>'expires_at')::timestamptz,
                  p_values->>'reason',p_actor)
          on conflict (user_id) do update set weekly_limit = excluded.weekly_limit, expires_at = excluded.expires_at,
            reason = excluded.reason, updated_by = p_actor, updated_at = now();
      end if;
    when 'users.reset_ai_usage' then
      delete from public.ai_managed_usage where user_id = p_id::uuid and week_start = (p_values->>'week_start')::date;
    when 'extensions.create_submission' then
      insert into public.navopath_extension_submissions
        (id,extension_id,kind,name,version,api_version,author,submitter_user_id,package_url,sha256,manifest,validation_report)
      values (p_id::uuid,p_values->>'extension_id',p_values->>'kind',p_values->>'name',p_values->>'version',
        (p_values->>'api_version')::integer,p_values->>'author',p_actor,p_values->>'package_url',p_values->>'sha256',
        p_values->'manifest',p_values->'validation_report');
    when 'extensions.review_submission' then
      update public.navopath_extension_submissions set status = p_values->>'status', review_note = p_values->>'review_note',
        reviewed_by = p_actor, reviewed_at = now(), updated_at = now()
        where id = p_id::uuid and (
          (status = 'pending' and p_values->>'status' in ('approved','rejected'))
          or (p_values->>'actor_role' in ('admin','owner') and (
            (status in ('pending','approved','rejected','published') and p_values->>'status' = 'archived')
            or (status = 'approved' and p_values->>'status' in ('published','rejected'))
            or (status = 'rejected' and p_values->>'status' = 'pending')
          ))
        );
      if not found then raise exception 'Submission unavailable' using errcode = 'PT409'; end if;
    when 'diagnostics.revoke_mcp_token' then
      update public.navopath_mcp_tokens set revoked_at = now() where id = p_id::uuid and revoked_at is null;
      if not found then raise exception 'Token unavailable' using errcode = 'PT409'; end if;
    when 'diagnostics.retry_workspace_event' then
      raise exception 'Workspace event retries are not enabled for this deployment' using errcode = 'PT403';
    when 'ops.upsert_config' then
      insert into public.navopath_platform_config(key,category,value,description,updated_by)
        values (p_id,p_values->>'category',p_values->'value',p_values->>'description',p_actor)
        on conflict (key) do update set category = excluded.category, value = excluded.value,
          description = excluded.description, updated_by = p_actor, updated_at = now();
    else raise exception 'Unknown action';
  end case;
  insert into public.navopath_admin_audit_logs(actor_user_id,actor_email,action,target_type,target_id,payload)
    values (p_actor,p_email,p_action,p_type,p_id,p_audit);
end;
$function$;
grant execute on function public.resolve_ai_managed_chat_limit(uuid,integer) to authenticated;