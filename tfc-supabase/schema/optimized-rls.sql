-- Applied to Canadian TFC project rhevzapnzfceecfwvicp.
-- Rewrites authenticated claims to be initialized once per statement.
alter policy tfc_profile_read on public.tfc_profiles
 using(firebase_uid=((select auth.jwt())->>'sub') or ((select auth.jwt())->>'tfc_role')='admin');
alter policy tfc_app_read on public.tfc_applications
 using(client_uid=((select auth.jwt())->>'sub') or ((select auth.jwt())->>'tfc_role')='admin');
alter policy tfc_messages_client_write on public.tfc_messages
 with check(sender_role='client' and author_uid=((select auth.jwt())->>'sub')
 and exists(select 1 from public.tfc_applications a
  where a.id=application_id and a.client_uid=((select auth.jwt())->>'sub')));
alter policy tfc_notifications_read on public.tfc_notifications
 using(recipient_uid=((select auth.jwt())->>'sub') or ((select auth.jwt())->>'tfc_role')='admin');
alter policy tfc_notifications_update on public.tfc_notifications
 using(recipient_uid=((select auth.jwt())->>'sub') or ((select auth.jwt())->>'tfc_role')='admin')
 with check(recipient_uid=((select auth.jwt())->>'sub') or ((select auth.jwt())->>'tfc_role')='admin');
alter policy tfc_lenders_read on public.tfc_lenders
 using(((select auth.jwt())->>'tfc_role')='admin');
alter policy tfc_lender_submissions_read on public.tfc_lender_submissions
 using(((select auth.jwt())->>'tfc_role')='admin');
alter policy tfc_audit_read on public.tfc_audit_logs
 using(((select auth.jwt())->>'tfc_role')='admin');
