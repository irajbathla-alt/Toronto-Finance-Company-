-- Applied to Canadian TFC staging project rhevzapnzfceecfwvicp.
-- Default privileges on public tables would otherwise grant authenticated
-- INSERT/UPDATE and email-outbox access despite restrictive RLS policies.
revoke all on public.tfc_profiles,public.tfc_applications,public.tfc_messages,
 public.tfc_notifications,public.tfc_documents,public.tfc_signature_events,
 public.tfc_lenders,public.tfc_lender_submissions,public.tfc_email_outbox,
 public.tfc_email_events,public.tfc_audit_logs from authenticated;
grant select on public.tfc_profiles,public.tfc_applications,public.tfc_messages,
 public.tfc_notifications,public.tfc_documents,public.tfc_signature_events,
 public.tfc_lenders,public.tfc_lender_submissions,public.tfc_audit_logs to authenticated;
