-- TFC staging only. Applied to Canadian project rhevzapnzfceecfwvicp.
-- Atomic, auditable status change. Direct client and authenticated users lack EXECUTE;
-- only the Firebase-validated, UID-authorized Edge Function uses service_role RPC.
create or replace function public.tfc_staging_admin_set_status(
  p_id uuid, p_expected_status text, p_new_status text, p_actor_uid text
) returns jsonb
language plpgsql security invoker
set search_path = public
as $$
declare v_old text; v_ref text;
begin
  if p_new_status is null or p_new_status not in (
    'Account Created','Statements Required','Ready for Review','Under Review',
    'Additional Documents Required','Conditional Approval','Approved','Declined','Funded'
  ) then
    raise exception 'Invalid status' using errcode = '22023';
  end if;
  if p_actor_uid is null or length(p_actor_uid) not between 1 and 128 then
    raise exception 'Invalid actor' using errcode = '22023';
  end if;
  select status,application_ref into v_old,v_ref from public.tfc_applications
    where id=p_id for update;
  if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
  if v_old is distinct from p_expected_status then
    return jsonb_build_object('ok',false,'reason','conflict','current_status',v_old);
  end if;
  if v_old = p_new_status then
    return jsonb_build_object('ok',true,'changed',false,'status',v_old);
  end if;
  update public.tfc_applications set status=p_new_status, updated_at=now() where id=p_id;
  insert into public.tfc_audit_logs(application_id,actor_uid,action,details)
    values(p_id,p_actor_uid,'staging_admin_status_update',
      jsonb_build_object('before',v_old,'after',p_new_status,'application_ref',v_ref,
                         'email_sent',false));
  return jsonb_build_object('ok',true,'changed',true,'previous_status',v_old,'status',p_new_status);
end $$;
revoke all on function public.tfc_staging_admin_set_status(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.tfc_staging_admin_set_status(uuid,text,text,text) to service_role;
