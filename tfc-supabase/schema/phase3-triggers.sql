-- Run AFTER phase3-function-snapshot.sql.
-- Functions are defined in phase3-function-snapshot.sql. Register triggers afterwards.
drop trigger if exists tfc_queue_new_application_email on public.tfc_applications;
create trigger tfc_queue_new_application_email after insert on public.tfc_applications
 for each row execute function public.tfc_queue_signup_notification();
drop trigger if exists tfc_queue_message_email on public.tfc_messages;
create trigger tfc_queue_message_email after insert on public.tfc_messages
 for each row execute function public.tfc_queue_message_email();
drop trigger if exists tfc_queue_signed_pdf_email on public.tfc_signature_events;
create trigger tfc_queue_signed_pdf_email after insert on public.tfc_signature_events
 for each row execute function public.tfc_queue_signed_pdf_email();

