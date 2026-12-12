-- Applied to Canadian TFC project rhevzapnzfceecfwvicp.
-- Restrictive policies deny all other JWT issuers including unapproved Firebase projects.
-- Hosted Supabase also validates the Firebase provider at its Auth integration layer.
do $tfc$
declare tab text;
begin
  foreach tab in array array[
    'tfc_profiles','tfc_applications','tfc_messages','tfc_notifications',
    'tfc_documents','tfc_signature_events','tfc_lenders','tfc_lender_submissions',
    'tfc_email_outbox','tfc_email_events','tfc_audit_logs'
  ] loop
    execute format(
      'create policy tfc_firebase_project_only on public.%I as restrictive for all to authenticated using (((select auth.jwt())->>''iss'') = ''https://securetoken.google.com/toronto-finance-company-auth'' and ((select auth.jwt())->>''aud'') = ''toronto-finance-company-auth'') with check (((select auth.jwt())->>''iss'') = ''https://securetoken.google.com/toronto-finance-company-auth'' and ((select auth.jwt())->>''aud'') = ''toronto-finance-company-auth'')',
      tab
    );
  end loop;
end $tfc$;