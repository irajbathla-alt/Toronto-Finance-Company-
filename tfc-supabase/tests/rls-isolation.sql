-- TFC isolated RLS regression test. Manually executed successfully on
-- rhevzapnzfceecfwvicp; all mock clients and applications ROLLED BACK.
-- This tests Postgres RLS, not cryptographic token verification or Firebase provider setup.
begin;
insert into public.tfc_profiles(firebase_uid,email) values
 ('tfc_rls_test_alice','rls-alice@example.invalid'),
 ('tfc_rls_test_bob','rls-bob@example.invalid');
insert into public.tfc_applications(application_ref,client_uid,client_name,client_email)
 values ('TFC-RLS-ALICE-TEST','tfc_rls_test_alice','Alice','rls-alice@example.invalid'),
 ('TFC-RLS-BOB-TEST','tfc_rls_test_bob','Bob','rls-bob@example.invalid');
set local role authenticated;
do $test$
declare visible integer;
begin
 perform set_config('request.jwt.claims','{"sub":"tfc_rls_test_alice","role":"authenticated","iss":"https://securetoken.google.com/toronto-finance-company-auth","aud":"toronto-finance-company-auth"}',true);
 select count(*) into visible from public.tfc_applications where application_ref like 'TFC-RLS-%-TEST';
 if visible<>1 then raise exception 'Alice must see 1 application; got %',visible; end if;
 perform set_config('request.jwt.claims','{"sub":"tfc_rls_test_bob","role":"authenticated","iss":"https://securetoken.google.com/toronto-finance-company-auth","aud":"toronto-finance-company-auth"}',true);
 select count(*) into visible from public.tfc_applications where application_ref like 'TFC-RLS-%-TEST';
 if visible<>1 then raise exception 'Bob must see 1 application; got %',visible; end if;
 perform set_config('request.jwt.claims','{"sub":"tfc_rls_test_alice","role":"authenticated","iss":"https://securetoken.google.com/another-firebase-project","aud":"another-firebase-project"}',true);
 select count(*) into visible from public.tfc_applications where application_ref like 'TFC-RLS-%-TEST';
 if visible<>0 then raise exception 'Wrong Firebase must see 0 applications; got %',visible; end if;
 perform set_config('request.jwt.claims','{"sub":"tfc_rls_test_alice","role":"authenticated","tfc_role":"admin","iss":"https://securetoken.google.com/toronto-finance-company-auth","aud":"toronto-finance-company-auth"}',true);
 select count(*) into visible from public.tfc_applications where application_ref like 'TFC-RLS-%-TEST';
 if visible<>2 then raise exception 'Admin must see 2 applications; got %',visible; end if;
end $test$;
rollback;
