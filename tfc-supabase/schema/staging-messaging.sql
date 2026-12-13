-- TFC Supabase Canada staging-only transactional messaging.
-- Applied in project rhevzapnzfceecfwvicp. Only Edge Function using
-- service-role authorization can execute; verified identity and
-- application ownership must be enforced by the API first.
create or replace function public.tfc_staging_post_message(
 p_application_id uuid, p_actor_uid text, p_sender_role text,
 p_body text, p_idempotency_key text, p_admin_uid text default null
) returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_owner text; v_message_id uuid; v_recipient text;
begin
 if p_sender_role not in ('admin','client')
   or p_actor_uid is null or length(p_actor_uid) not between 1 and 128
   or p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128
   or p_body is null or length(btrim(p_body)) not between 1 and 20000
 then raise exception 'Invalid message' using errcode='22023'; end if;
 select client_uid into v_owner from public.tfc_applications
  where id=p_application_id for share;
 if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if p_sender_role='client' and v_owner <> p_actor_uid then
   return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_sender_role='admin' and (p_admin_uid is null or p_admin_uid <> p_actor_uid
    or not exists(select 1 from public.tfc_admin_access where firebase_uid=p_actor_uid and enabled=true))
 then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 select id into v_message_id from public.tfc_messages
  where application_id=p_application_id and idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'message_id',v_message_id,'email_sent',false); end if;
 insert into public.tfc_messages(application_id,author_uid,sender_role,body,idempotency_key)
 values(p_application_id,p_actor_uid,p_sender_role,btrim(p_body),p_idempotency_key)
 on conflict(application_id,idempotency_key) do nothing returning id into v_message_id;
 if v_message_id is null then
  select id into v_message_id from public.tfc_messages where application_id=p_application_id and idempotency_key=p_idempotency_key;
  return jsonb_build_object('ok',true,'duplicate',true,'message_id',v_message_id,'email_sent',false);
 end if;
 if p_sender_role='admin' then
  v_recipient:=v_owner;
 else
  select firebase_uid into v_recipient from public.tfc_admin_access
   where enabled=true order by granted_at limit 1;
 end if;
 if v_recipient is not null then
  insert into public.tfc_notifications(application_id,recipient_uid,event_type,title,event_key)
  values(p_application_id,v_recipient,'new_message','New CRM message','staging_message:'||v_message_id::text)
  on conflict(event_key) do nothing;
 end if;
 insert into public.tfc_audit_logs(application_id,actor_uid,action,details)
 values(p_application_id,p_actor_uid,'staging_message_created',
 jsonb_build_object('message_id',v_message_id,'sender_role',p_sender_role,'email_sent',false));
 return jsonb_build_object('ok',true,'duplicate',false,'message_id',v_message_id,
 'recipient_notified',v_recipient is not null,'email_sent',false);
end $$;
revoke all on function public.tfc_staging_post_message(uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.tfc_staging_post_message(uuid,text,text,text,text,text) to service_role;
