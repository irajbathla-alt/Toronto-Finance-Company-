-- TFC CANADIAN STAGING ONLY: complete verified CRM function snapshot, 2026-12-12.
-- Apply after baseline schema, Phase 3 tables, and document-label columns.
-- This does not touch production Apps Script or any VFC database.

CREATE OR REPLACE FUNCTION public.tfc_claim_next_email_for_dispatch()
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare r public.tfc_email_outbox%rowtype;
begin
 select * into r from public.tfc_email_outbox
 where status in ('queued','failed') and attempts < 5 and next_attempt_at <= now()
 and template_data->>'staging_only'='false'
 order by created_at for update skip locked limit 1;
 if not found then return null; end if;
 update public.tfc_email_outbox
 set status='processing',attempts=attempts+1,processing_started_at=now(),updated_at=now()
 where id=r.id;
 return jsonb_build_object('id',r.id,'application_id',r.application_id,
   'event_key',r.event_key,'event_type',r.event_type,
  'recipient_email',r.recipient_email,'template_key',r.template_key,'template_data',r.template_data);
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_finalize_signature_receipt(p_intent_id uuid, p_signer_uid text, p_sha256 text, p_server_evidence jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare r public.tfc_signature_upload_intents%rowtype; v_doc uuid; v_event uuid;
begin
 if p_sha256 is null or p_sha256 !~ '^[a-f0-9]{64}$' then raise exception 'Invalid hash' using errcode='22023'; end if;
 select * into r from public.tfc_signature_upload_intents where id=p_intent_id for update;
 if not found or r.signer_uid is distinct from p_signer_uid then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if r.completed_at is not null then return jsonb_build_object('ok',true,'duplicate',true,'document_id',r.signed_document_id,'signature_event_id',r.signature_event_id); end if;
 if r.expires_at < now() then return jsonb_build_object('ok',false,'reason','expired'); end if;
 if not exists(select 1 from public.tfc_applications where id=r.application_id and client_uid=r.signer_uid) then
   return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 insert into public.tfc_documents(application_id,category,storage_path,original_name,document_label,
 mime_type,size_bytes,sha256,uploaded_by_uid)
 values(r.application_id,'Signed Applications',r.storage_path,r.signed_name,
 'Signed Business Financing Application','application/pdf',r.declared_size,p_sha256,r.signer_uid)
 returning id into v_doc;
 insert into public.tfc_signature_events(application_id,signer_uid,event_type,signed_pdf_document_id,evidence)
 values(r.application_id,r.signer_uid,'signed_application_received',v_doc,
 jsonb_build_object('document_id',r.document_id,'signer_name',r.signer_name,
 'method',r.signature_method,'consent_accepted',r.consent_accepted,
 'consent_version',r.consent_version,'server_received_at',now(),
 'pdf_sha256',p_sha256,'pdf_size_bytes',r.declared_size) || p_server_evidence)
 returning id into v_event;
 update public.tfc_signature_upload_intents
 set completed_at=now(),signature_event_id=v_event,signed_document_id=v_doc where id=r.id;
 insert into public.tfc_audit_logs(application_id,actor_uid,action,details)
 values(r.application_id,r.signer_uid,'signed_application_received',
 jsonb_build_object('signed_document_id',v_doc,'signature_event_id',v_event,'pdf_sha256',p_sha256));
 return jsonb_build_object('ok',true,'duplicate',false,'document_id',v_doc,'signature_event_id',v_event);
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_queue_message_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_client_email text; v_recipient text; v_kind text;
begin
 select client_email into v_client_email from public.tfc_applications where id=new.application_id;
 if new.sender_role='admin' then
  v_recipient:=v_client_email;
  v_kind:='client_new_message';
 else
  v_recipient:='info@torontofinancecompany.com';
  v_kind:='admin_new_message';
 end if;
 insert into public.tfc_email_outbox(application_id,event_key,event_type,
 recipient_email,template_key,template_data,status)
 values(new.application_id,'staging_message_email:'||new.id::text,'new_message',
 v_recipient,v_kind,jsonb_build_object('body',left(new.body,6000),'staging_only',true),'queued')
 on conflict(event_key) do nothing;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_queue_signed_pdf_email()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ref text;
begin
 if new.event_type <> 'signed_application_received' then return new; end if;
 select application_ref into v_ref from public.tfc_applications where id=new.application_id;
 insert into public.tfc_email_outbox(application_id,event_key,event_type,
  recipient_email,template_key,template_data,status)
 values(new.application_id,'staging_signature_email:'||new.id::text,'signed_application',
 'info@torontofinancecompany.com','admin_signed_application',
 jsonb_build_object('application_ref',v_ref,'document_id',new.signed_pdf_document_id,
  'staging_only',true),'queued')
 on conflict(event_key) do nothing;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_queue_signup_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.tfc_email_outbox(application_id,event_key,event_type,recipient_email,template_key,template_data,status)
  values(new.id,'staging_signup:'||new.id::text,'new_application',
         'info@torontofinancecompany.com','admin_new_application',
         jsonb_build_object('business',new.business_name,'client_name',new.client_name,
          'application_ref',new.application_ref,'staging_only',true),'queued')
  on conflict(event_key) do nothing;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_staging_admin_set_status(p_id uuid, p_expected_status text, p_new_status text, p_actor_uid text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_staging_admin_update_notify(p_id uuid, p_expected_status text, p_new_status text, p_actor_uid text, p_event_key text, p_message text, p_send_email boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare a record; r jsonb; v_to text;
begin
 if p_actor_uid is null or not exists(
  select 1 from public.tfc_admin_access where firebase_uid=p_actor_uid and enabled=true
 ) then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_event_key is null or p_event_key !~ '^[A-Za-z0-9:_-]{8,128}$'
  or p_message is null or length(p_message)>6000 then
  raise exception 'Invalid update metadata' using errcode='22023'; end if;
 select client_email into v_to from public.tfc_applications where id=p_id;
 if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 select public.tfc_staging_admin_set_status(p_id,p_expected_status,p_new_status,p_actor_uid) into r;
 if r->>'ok' <> 'true' then return r; end if;
 if p_send_email then
   insert into public.tfc_email_outbox(application_id,event_key,event_type,
    recipient_email,template_key,template_data,status)
   values(p_id,'staging_admin_update:'||p_event_key,'client_update',
    v_to,'client_status_update',jsonb_build_object(
      'new_status',p_new_status,'message',p_message,'staging_only',true),'queued')
   on conflict(event_key) do nothing;
 end if;
 return r || jsonb_build_object('email_queued',p_send_email,'email_sent',false);
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_staging_client_decision(p_application_id uuid, p_client_uid text, p_decision text, p_note text, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare a public.tfc_applications%rowtype; e uuid; admin_uid text;
begin
 if p_decision not in ('Proceed','Request More Information')
  or p_note is null or length(p_note)>5000
  or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9:_-]{8,128}$'
 then raise exception 'Invalid client decision' using errcode='22023';end if;
 select * into a from public.tfc_applications where id=p_application_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','not_found');end if;
 if a.client_uid<>p_client_uid then return jsonb_build_object('ok',false,'reason','forbidden');end if;
 select id into e from public.tfc_client_decision_events
  where application_id=p_application_id and idempotency_key=p_idempotency_key;
 if found then return jsonb_build_object('ok',true,'duplicate',true,'decision',p_decision);end if;
 insert into public.tfc_client_decision_events(application_id,client_uid,decision,note,idempotency_key)
 values(p_application_id,p_client_uid,p_decision,p_note,p_idempotency_key) returning id into e;
 update public.tfc_applications set
  application_data=application_data||jsonb_build_object('clientDecision',p_decision,
   'clientDecisionNote',p_note,'clientDecisionAt',now()),updated_at=now()
 where id=p_application_id;
 select firebase_uid into admin_uid from public.tfc_admin_access
 where enabled=true order by granted_at limit 1;
 if admin_uid is not null then
  insert into public.tfc_notifications(application_id,recipient_uid,event_type,title,event_key)
  values(p_application_id,admin_uid,'client_decision','Client response to offer',
    'staging_client_decision:'||e::text)
  on conflict(event_key) do nothing;
 end if;
 insert into public.tfc_email_outbox(application_id,event_key,event_type,recipient_email,
  template_key,template_data,status)
 values(p_application_id,'staging_client_decision_email:'||e::text,'client_decision',
 'info@torontofinancecompany.com','admin_client_decision',
 jsonb_build_object('decision',p_decision,'note',p_note,'application_ref',a.application_ref,
   'staging_only',true),'queued')
 on conflict(event_key) do nothing;
 insert into public.tfc_audit_logs(application_id,actor_uid,action,details)
 values(p_application_id,p_client_uid,'staging_client_decision',
  jsonb_build_object('decision',p_decision,'event_id',e));
 return jsonb_build_object('ok',true,'duplicate',false,'decision',p_decision);
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_staging_create_lender_package(p_application_id uuid, p_admin_uid text, p_lender_id uuid, p_document_ids uuid[], p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_email text; v_lender_name text; v_count integer; v_bytes bigint; v_submission uuid;
 v_ref text; v_existing public.tfc_lender_submissions%rowtype;
begin
 if not exists(select 1 from public.tfc_admin_access where firebase_uid=p_admin_uid and enabled=true)
  then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9:_-]{8,128}$'
  or p_document_ids is null or cardinality(p_document_ids)<1 or cardinality(p_document_ids)>12
  then raise exception 'Invalid lender package' using errcode='22023'; end if;
 select * into v_existing from public.tfc_lender_submissions where idempotency_key=p_idempotency_key;
 if found then
  if v_existing.application_id<>p_application_id or v_existing.lender_id<>p_lender_id or
     v_existing.selected_document_ids<>p_document_ids then
   return jsonb_build_object('ok',false,'reason','key_conflict');end if;
  return jsonb_build_object('ok',true,'duplicate',true,'submission_id',v_existing.id,
   'email_sent',false);
 end if;
 select application_ref into v_ref from public.tfc_applications where id=p_application_id;
 if not found then return jsonb_build_object('ok',false,'reason','application_not_found');end if;
 select name,submission_email into v_lender_name,v_email from public.tfc_lenders
  where id=p_lender_id and active=true;
 if not found or v_email is null or position('@' in v_email)=0
  then return jsonb_build_object('ok',false,'reason','lender_unavailable');end if;
 if cardinality(array(select distinct unnest(p_document_ids)))<>cardinality(p_document_ids)
  then return jsonb_build_object('ok',false,'reason','duplicate_document_ids');end if;
 select count(*),coalesce(sum(size_bytes),0) into v_count,v_bytes from public.tfc_documents
  where application_id=p_application_id and id=any(p_document_ids);
 if v_count<>cardinality(p_document_ids) or v_bytes>15000000
  then return jsonb_build_object('ok',false,'reason','documents_missing_or_too_large');end if;
 insert into public.tfc_lender_submissions(application_id,lender_id,selected_document_ids,
  submission_status,idempotency_key)
 values(p_application_id,p_lender_id,p_document_ids,'queued',p_idempotency_key)
 returning id into v_submission;
 insert into public.tfc_email_outbox(application_id,event_key,event_type,recipient_email,
  template_key,template_data,status)
 values(p_application_id,'staging_lender:'||v_submission::text,'lender_submission',
  v_email,'lender_document_package',
  jsonb_build_object('submission_id',v_submission,'application_ref',v_ref,
   'lender_name',v_lender_name,'staging_only',true),'queued');
 insert into public.tfc_audit_logs(application_id,actor_uid,action,details)
 values(p_application_id,p_admin_uid,'staging_lender_package_queued',
  jsonb_build_object('submission_id',v_submission,'document_count',v_count,
    'total_bytes',v_bytes,'email_sent',false));
 return jsonb_build_object('ok',true,'duplicate',false,'submission_id',v_submission,
  'selected_documents',v_count,'email_queued',true,'email_sent',false);
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_staging_post_message(p_application_id uuid, p_actor_uid text, p_sender_role text, p_body text, p_idempotency_key text, p_admin_uid text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_staging_save_admin_client_update(p_application_id uuid, p_admin_uid text, p_expected_updated_at timestamp with time zone, p_fields jsonb, p_email_event_key text DEFAULT NULL::text, p_send_email boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare r public.tfc_applications%rowtype; v_business text; v_status text;
 v_payload jsonb; v_allowed text[]; v_key text; v_value jsonb; v_changes jsonb;
begin
 if p_admin_uid is null or not exists(select 1 from public.tfc_admin_access
    where firebase_uid=p_admin_uid and enabled=true)
 then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_fields is null or jsonb_typeof(p_fields)<>'object' or
    length(p_fields::text)>25000 then raise exception 'Invalid fields' using errcode='22023'; end if;
 v_allowed:=array['business','status','advisor','approvedAmount','quote','term',
  'paymentFrequency','paymentAmount','numberPayments','totalRepayment',
  'documentsRequested','notes','additionalDocsEnabled','messageTitle','messageBody'];
 for v_key,v_value in select key,value from jsonb_each(p_fields) loop
  if not (v_key=any(v_allowed)) or jsonb_typeof(v_value) not in ('string','boolean','number','null')
    or length(v_value::text)>7000
  then raise exception 'Invalid update field' using errcode='22023'; end if;
 end loop;
 select * into r from public.tfc_applications where id=p_application_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if p_expected_updated_at is not null and r.updated_at is distinct from p_expected_updated_at
 then return jsonb_build_object('ok',false,'reason','conflict','current_updated_at',r.updated_at); end if;
 v_business:=r.business_name;
 if p_fields ? 'business' then
  v_business:=trim(p_fields->>'business');
  if length(v_business)>300 then raise exception 'Business name too long' using errcode='22023'; end if;
 end if;
 v_status:=r.status;
 if p_fields ? 'status' then
  v_status:=p_fields->>'status';
  if v_status not in ('Account Created','Statements Required','Ready for Review',
   'Under Review','Additional Documents Required','Conditional Approval','Approved',
   'Declined','Funded') then raise exception 'Invalid status' using errcode='22023'; end if;
 end if;
 if p_send_email and (p_email_event_key is null
   or p_email_event_key !~ '^[A-Za-z0-9:_-]{8,128}$')
 then raise exception 'Email event ID required' using errcode='22023'; end if;
 v_payload:=p_fields - 'business' - 'status';
 v_changes:=jsonb_build_object('before_status',r.status,'after_status',v_status,
   'fields',to_jsonb(array(select jsonb_object_keys(p_fields))),
   'email_requested',p_send_email);
 update public.tfc_applications
 set business_name=v_business,status=v_status,
     application_data=application_data||v_payload,updated_at=now()
 where id=p_application_id;
 insert into public.tfc_audit_logs(application_id,actor_uid,action,details)
 values(p_application_id,p_admin_uid,'staging_admin_client_update',v_changes);
 insert into public.tfc_notifications(application_id,recipient_uid,event_type,title,event_key)
 values(p_application_id,r.client_uid,'client_update',
   'Your financing application has been updated',
   'staging_client_update:'||p_application_id::text||':'||
   coalesce(p_email_event_key,substr(md5(random()::text),1,24)))
 on conflict(event_key) do nothing;
 if p_send_email then
  insert into public.tfc_email_outbox(application_id,event_key,event_type,
    recipient_email,template_key,template_data,status)
  values(p_application_id,'staging_client_update:'||p_email_event_key,'client_update',
   r.client_email,'client_status_update',
   jsonb_build_object('new_status',v_status,
    'message',coalesce(p_fields->>'messageBody',p_fields->>'notes',''),
    'staging_only',true),'queued')
  on conflict(event_key) do nothing;
 end if;
 return jsonb_build_object('ok',true,'status',v_status,'business_name',v_business,
  'email_queued',p_send_email,'email_sent',false);
end $function$;

CREATE OR REPLACE FUNCTION public.tfc_staging_save_client_form(p_application_id uuid, p_client_uid text, p_fields jsonb, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare r public.tfc_applications%rowtype; k text; v jsonb; allowed text[];
begin
 if p_fields is null or jsonb_typeof(p_fields)<>'object' or length(p_fields::text)>25000
 then raise exception 'Invalid form' using errcode='22023'; end if;
 allowed:=array['legalName','nature','employees','revenue','businessAddress',
  'registrationYear','bank','ownerName','dob','phone','ownerAddress',
  'industry','years','purpose','city','province','postal','address',
  'annualRevenue','businessPhone','tradeName'];
 for k,v in select key,value from jsonb_each(p_fields) loop
  if not(k=any(allowed)) or jsonb_typeof(v) not in ('string','number','boolean','null')
   or length(v::text)>3000 then raise exception 'Unrecognized client form field' using errcode='22023'; end if;
 end loop;
 select * into r from public.tfc_applications where id=p_application_id for update;
 if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
 if r.client_uid<>p_client_uid then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
 if p_expected_updated_at is not null and r.updated_at is distinct from p_expected_updated_at then
  return jsonb_build_object('ok',false,'reason','conflict','current_updated_at',r.updated_at); end if;
 update public.tfc_applications set
  application_data=application_data||p_fields,
  phone=case when p_fields ? 'phone' then left(p_fields->>'phone',60) else phone end,
  updated_at=now() where id=p_application_id;
 insert into public.tfc_audit_logs(application_id,actor_uid,action,details)
 values(p_application_id,p_client_uid,'staging_client_form_saved',
  jsonb_build_object('changed_fields',to_jsonb(array(select jsonb_object_keys(p_fields)))));
 return jsonb_build_object('ok',true,'application_id',p_application_id);
end $function$;

-- Protected browser-direct RPC execution: service-role Edge Function only.
revoke all on function public.tfc_staging_admin_set_status(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.tfc_staging_admin_set_status(uuid,text,text,text) to service_role;
revoke all on function public.tfc_staging_post_message(uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.tfc_staging_post_message(uuid,text,text,text,text,text) to service_role;
revoke all on function public.tfc_finalize_signature_receipt(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.tfc_finalize_signature_receipt(uuid,text,text,jsonb) to service_role;
revoke all on function public.tfc_staging_admin_update_notify(uuid,text,text,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.tfc_staging_admin_update_notify(uuid,text,text,text,text,text,boolean) to service_role;
revoke all on function public.tfc_claim_next_email_for_dispatch() from public,anon,authenticated;
grant execute on function public.tfc_claim_next_email_for_dispatch() to service_role;
revoke all on function public.tfc_staging_save_admin_client_update(uuid,text,timestamptz,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.tfc_staging_save_admin_client_update(uuid,text,timestamptz,jsonb,text,boolean) to service_role;
revoke all on function public.tfc_staging_save_client_form(uuid,text,jsonb,timestamptz) from public,anon,authenticated;
grant execute on function public.tfc_staging_save_client_form(uuid,text,jsonb,timestamptz) to service_role;
revoke all on function public.tfc_staging_create_lender_package(uuid,text,uuid,uuid[],text) from public,anon,authenticated;
grant execute on function public.tfc_staging_create_lender_package(uuid,text,uuid,uuid[],text) to service_role;
revoke all on function public.tfc_staging_client_decision(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.tfc_staging_client_decision(uuid,text,text,text,text) to service_role;
