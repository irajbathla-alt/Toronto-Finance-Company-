## Simplified TFC migration status — December 12, 2026

The user explicitly authorized implementation without step-by-step manual instructions. Original production HTML/CSS/JS files are unmodified and original Apps Script remains operational. No historical client rows are to be imported; only existing test fixtures are present.

### Same-layout preview (GitHub main, independent from production routes)
- Apply: https://torontofinancecompany.com/apply-supabase-parity.html
- Email verification: https://torontofinancecompany.com/verify-email-supabase-parity.html
- Login: https://torontofinancecompany.com/login-supabase-parity.html
- Client dashboard: https://torontofinancecompany.com/client-supabase-parity.html
- Admin portal: https://torontofinancecompany.com/admin-supabase-parity.html
- Companion adapters: tfc-client-parity-bridge.js, tfc-admin-parity-bridge.js, admin-supabase-parity.js, admin-supabase-parity-extensions.js, tfc-stage-config.js.

All five original inline CSS blocks compared byte-for-byte against preview CSS and matched exactly. The original source files remain unchanged. No old Apps Script JSONP/no-cors transport in the cloned pages. Preview links are not inserted into the original site navigation.

### Backend
Supabase Canadian project rhevzapnzfceecfwvicp, function tfc-crm-staging ACTIVE v22, verified Firebase UID server allowlist. List/detail, client business forms, admin update, per-client messages and statuses, offer decisions, notifications, private document folders, administrator-only history, e-sign PDF receipt, original signed PDF format reuse, lender document package selection, and fail-closed staged mail queue implemented.

### Release blockers — no production cutover yet
1. Verified real outbound email provider and sender identity for info@torontofinancecompany.com; safe secret setup, delivery/bounce webhooks and scheduled dispatch. No email has been accepted/delivered. All staged jobs have staging_only=true and cannot be sent.
2. Authenticated iPhone/desktop browser end-to-end regression on complete real workflow including signup verification, 2-client isolation, original carousel, unique-file folders, final signed PDF, lender attachments. The signed PDF and full lender mail flows have **not** passed browser tests.
3. Complete live AppScript -> Supabase cutover mapping, closing any remaining functionality gaps (including removal of legacy Open Drive control and provider delivery semantics) while keeping ALL original visual CSS, navigation and animations, then verify an immediate rollback path.
No modifications may be made to the VFC project.

---
# Phase 3 migration execution checkpoint — 2026-12-12

**User-authorized goal:** Replace only Toronto Finance Company's backend, preserving the existing Admin Portal and Client Dashboard HTML/CSS/carousel/signature PDF layout. No actual client records exist; skip all historical migration. This is NOT the Vancouver Finance Company project.

**Current deployment:** Canadian Supabase project rhevzapnzfceecfwvicp, Firebase project toronto-finance-company-auth, Edge Function tfc-crm-staging version 19 active (subject to later deployment). Main production admin.html/client-dashboard.html/portal.css were NOT modified. Original Apps Script continues to serve production.

**Backend staged:** secure verified Firebase JWT + pinned admin UID; application list/client details; client form and admin field persistence; atomic status updates/audit; client offer responses; in-app messages; notifications and read status; shared client/admin document folder upload/labels/private download with client unable to see admin audit; server-verified signed PDF receipt SHA-256 and immutable signed-applications bucket; exact selected-file lender packages including duplicate filenames; email outbox with unique event IDs and server-only Resend dispatcher that FAILS CLOSED unless provider is configured. Staging outbox jobs are marked staging_only=true and cannot be sent by the dispatcher. No signed PDF, lender package, or mailer is considered proven end-to-end until browser/provider tests.

**Schema snapshot:** apply schema/phase3-supporting-tables-and-triggers.sql first, then schema/phase3-function-snapshot.sql, then schema/phase3-triggers.sql, after baseline schema and earlier migrations. Beware the snapshot covers exact function definitions; future changes should refresh it.

**Security/testing:** direct authenticated/anon RPC calls prohibited; all writes use Firebase-verified server gateway. Check get_issues and data readbacks. SQL rollback tests passed for signed PDF receipt, client/admin update, messaging, role denial and status collision. A lender SQL smoke test was blocked by tool safety checks; don't present it as a pass. Existing test application and one private test document are present. No real email has been accepted, and no signed PDF has been stored.

**Remaining to release (blocking):**
1. Implement and test a backend adapter **inside the ORIGINAL portal layouts**, not the standalone testing page, without altering HTML/CSS appearance. Preserve full iPhone login, carousel, PDF and admin UI.
2. Confirm a verified transactional sender identity info@torontofinancecompany.com with secure RESEND_API_KEY, TFC_EMAIL_FROM, TFC_EMAIL_ENABLED secrets. Use non-staging queue items only after production QA. Configure webhook delivery/bounce reporting and scheduled retries before go-live.
3. Run authenticated browser end-to-end on two unrelated Firebase clients and admin for uploads, names, documents, messages, lender packages, e-sign immutable PDFs and notifications. Confirm no cross-client data; ensure signed PDF audit evidence and email provider acceptance.
4. QA exact desktop/mobile visual parity, then cutover with a rollback option and one-and-only-one live email sender. Purge fake staging records before production.

**Do not claim production migration complete. No production API switch is authorized until the blockers pass.**

---
## Document folder and history policy (2026-12-12)
- Owner clarified: **only TFC admin sees the application activity history**. Clients must not see the admin's internal history, audit log, staff actions, or uploader UIDs.
- Client and admin upload to the **same logical document folders** attached to the same `tfc_applications.id` in the shared private `tfc-client-documents` bucket; no duplication or cross-project storage. Folder/category is the document's `category` metadata, with a unique private storage object path per upload. Identical filenames remain distinct.
- `GET /applications/:id/history` is **403 for non-admin clients** even if they own the application. File list `GET /applications/:id/documents` is readable by the owner, but strips `uploaded_by_uid` for clients. Only admins see uploader UIDs and the timeline.
- Both roles may upload to permitted categories via authenticated intent+completion flow. New uploads require descriptive `document_label`, may include explanatory `document_note`; original filename/date/size remain stored. Current test client file list has **no history section** and no uploader identity.
- Admin test portal has document labels, uploader identity and full activity history for authorized admin only.
- Supabase Edge Function version 12 active. These are staging implementations; complete authenticated browser upload/download and cross-client denial tests remain necessary before any production integration.

## Zero-history migration update (2026-12-12)
- User confirmed no actual historical TFC clients to migrate; only test records. Do not import prior Sheets/Drive data. See ZERO-DATA-CUTOVER-ACCEPTANCE.md.
- Existing production Admin Portal and Client Dashboard visual/layout assets **must remain exactly unchanged**. New standalone diagnostics are not intended as replacements.
- Supabase Edge Function version 10 ACTIVE with Firebase-signed JWT checks, manually approved TFC admin UID, application list/detail/status, authenticated in-app messaging + notifications, and staging-only private document intent/upload verification/short-lived download authorization.
- The standalone admin-supabase-test.html on main now has UI controls for staging messages and private test document upload/preview. Do not upload real confidential documents into the test fixtures.
- Messaging uses a server-only, idempotent transactional RPC in schema/staging-messaging.sql (migration applied). Browser-direct SQL function invocation prohibited; SQL transaction smoke tested and rolled back.
- Server-only private upload intent table applied. Browser anon/authenticated cannot directly read intents; file upload/preview has not yet passed a real browser end-to-end test.
- **NOT completed:** production email provider setup and webhook delivery; signup/client update/message email sending; server-signature PDF receipt/evidence; lender package email; original frontend backend-adapter switch; full mobile/desktop regression. Absolutely no production cutover.
- Existing signed PDF is built using jsPDF in client-dashboard.html, contains signature method, consent statement and audit-trail section, and uses the old Apps Script submitSignedApplication endpoint. Retain this exact PDF layout and consent wording during replacement. The current old send uses a no-cors POST and status polling, which must be replaced by a positive authenticated server acknowledgment.
- Synthetic demo staging application exists solely to test CRUD. Remove all test data before production activation. Staging email sending remains disabled.

## Phase 3 admin CRM slice (2026-12-12)
- Live-site GitHub `main` now contains a **separate** `admin-supabase-test.html` at `https://torontofinancecompany.com/admin-supabase-test.html`. Existing `admin.html`, `admin.js`, Apps Script, signup emails and client portal were not modified.
- Standalone admin view authenticates via Firebase project `toronto-finance-company-auth`, confirms the server-only TFC allowlist, and reads Canadian Supabase application list, individual details and updates a staging status with an audit trail.
- Supabase Edge Function `tfc-crm-staging` **version 7** is ACTIVE. New endpoints: GET `/admin/applications`; GET `/admin/applications/:id`; PATCH `/admin/applications/:id/status` with `expected_status` and `new_status`. All require verified Firebase identity AND pinned UID allowlist, otherwise 403. No email events are triggered.
- SQL migration `schema/admin-staging-status-rpc.sql` applied. Database update and audit insertion are atomic; stale expected status returns conflict. Function EXECUTE granted only to `service_role` (verified `anon=false`, `authenticated=false`). A SQL transaction-based synthetic status test was rolled back.
- One permanently labeled, synthetic **STAGING DEMO — NOT A REAL CLIENT** application exists for UI testing: reference `TFC-3f62923a-3a35-4e4a-b69f-945234b4f122`, fake client email at example.invalid, `application_data.staging_demo=true`. It must be removed before any real migration rehearsal.
- No historical CRM data imported, no document, PDF, lender, email or notification workflows migrated. No actual signed-in browser QA of this *new* admin view yet. Production remains Apps Script; no automatic switchover.

## Standalone GitHub Pages test site (2026-12-12)
- Separate `gh-pages` branch created in the existing TFC GitHub repository. Its tree contains **only** `index.html` (Firebase-to-Supabase diagnostic) and `.nojekyll`; the live site's `main` branch was not edited.
- Intended GitHub Pages URL: `https://irajbathla-alt.github.io/Toronto-Finance-Company-/`, **not verified as live yet**. The connected GitHub application cannot enable the repository's Pages source. To activate, open repo `Settings > Pages`, select `Deploy from a branch`, choose `gh-pages` and `/(root)`, Save. Verify Pages URL appears before claiming success.
- Firebase Console > Authentication > Settings > Authorized domains: add `irajbathla-alt.github.io` as an allowed domain to enable browser login and Google popup auth.
- Supabase staging API version 4 allows the GitHub Pages origin; the standalone Vercel project was paused and Vercel origins removed. Do not resume Vercel for this effort.
- Real browser login testing still required; do NOT enter production client financial documents in the staging diagnostic.

# TFC Firebase + Supabase integration (staging only)

## Firebase web configuration integrated (2026-12-12)
- Staging-only diagnostic HTML `tfc-supabase/staging-auth-test.html` added on migration branch using user-provided public Firebase web-app config (project ID `toronto-finance-company-auth`, app ID `1:494379883061:web:54acfe2bc5b27f8fa36f7c`, auth domain `toronto-finance-company-auth.firebaseapp.com`).
- Uses pinned Firebase modular SDK `13.4.0`; handles email/password and Google popup sign-in, signed Firebase ID-token refresh, JWT role claim inspection without logging token, and tests `/me`, `/profile`, and `/applications` against Canadian staging API.
- Diagnostic is NOT publicly deployed and NOT referenced from live website. Firebase Auth browser domain must be allowlisted for whichever trusted staging host eventually serves the file.
- Supabase backend function is deployed and verified ACTIVE, but a full end-to-end Firebase browser sign-in/API test has not been performed.
- Calling the live Edge Function from this execution environment is unavailable (outbound DNS not available); do not describe the API as smoke-tested.
- Required server-side prerequisite: Firebase Admin SDK must assign `role: authenticated` to test Firebase user (without overwriting other claims), and user must refresh ID token. For admin test, grant `tfc_role: admin` only via controlled staff verification.
- Never put production client financial documents or passwords in diagnostics, logs, or GitHub.

## Live deployed Firebase-verified staging endpoint
- Deployed Supabase Edge Function `tfc-crm-staging` to `rhevzapnzfceecfwvicp`; deployment status **ACTIVE** and function contents retrieved and verified from the target project.
- Routes: `GET /health` (non-sensitive), `GET /me`, `POST /profile`, `GET /applications`, `POST /applications`. All non-health routes independently validate signed Firebase JWT via Google's JWKS, project-specific issuer, audience, `role=authenticated`; registration/new app also require verified email.
- Function gateway's built-in JWT validation is deliberately disabled: its implementation uses `jose` cryptographic RS256 verification and rejects missing or invalid JWTs. Protected routes are NOT anonymous.
- No email or document action has been enabled and no production frontend references the staging API.
- Function code and test checklist committed at `functions/tfc-crm-staging/`.
- **Important test limitation:** app is deployed and the code retrieved from Supabase, but no real Firebase test-token invocation has been completed; outbound HTTP smoke from this execution environment was unavailable. An actual signed-in Firebase test account must run the test checklist before calling the API verified end-to-end.

## Firebase Third-Party Auth registration reported by user (2026-12-12)
- User reports Firebase provider was added in TFC Supabase dashboard. The Supabase MCP connector does **not expose provider configuration**, so presence of provider cannot be independently queried from current tools.
- TFC Firebase project ID: `toronto-finance-company-auth`, Supabase Canadian project `rhevzapnzfceecfwvicp`.
- **Completed real Postgres RLS isolation tests** with two simulated clients (Alice/Bob), a wrong-project Firebase issuer and a simulated admin JWT: each client saw exactly one own application, unrelated issuer saw 0, admin saw 2. SQL test was wrapped in `BEGIN...ROLLBACK`, with zero mock records remaining. Test script: `tests/rls-isolation.sql`.
- This does **not** prove a real Firebase ID token is accepted by Supabase or that every Firebase user has the required `role: authenticated` claim.
- Added `firebase-admin-claims.mjs` as server-only **non-deployed** helper that preserves existing custom claims and adds the required `role: authenticated`; admin role enrollment is deliberately not automated.
- Production `crm-integration.js` and `admin.js` remain Apps Script based; do not switch them without real Firebase token tests and QA.
- Next critical gate: configure claim provisioning on a trusted Firebase backend, refresh tokens, confirm real account can read own row and not another's; only then implement controlled document and email writes.

## Firebase ID confirmed / security applied (2026-12-12)
- TFC Firebase Project ID provided by account owner: `toronto-finance-company-auth`.
- Migration `tfc_restrict_to_firebase_project_issuer` applied in `rhevzapnzfceecfwvicp`, with restrictive policies on **all 11** TFC tables checking both Firebase issuer `https://securetoken.google.com/toronto-finance-company-auth` and audience `toronto-finance-company-auth`.
- SQL verified that all 11 policies exist; Supabase health, performance and security checks reported zero warnings.
- **Firebase is not yet registered** in Supabase Third-Party Auth; add Firebase provider with project ID in `https://supabase.com/dashboard/project/rhevzapnzfceecfwvicp/auth/third-party`. Tools currently lack a supported third-party provider integration action.
- Set Firebase `role: authenticated` custom claim using the Firebase Admin SDK on your trusted backend, never from user editable browser fields. Refresh the Firebase ID token after claim update. Grant `tfc_role: admin` only to server-approved staff, after validating staff authorization. Do not overwrite any existing custom claims without merging them.
- Neither the Firebase provider configuration, JWT role claims nor an actual signed-in client access test has been completed.
- Do not activate direct authenticated write permissions or sensitive data import until Firebase provider and cross-client RLS tests pass.

## Actual deployment status (2026-12-12)
- Canadian Supabase project `rhevzapnzfceecfwvicp` verified **ACTIVE_HEALTHY**.
- Applied migration `tfc_core_crm_staging_schema`: 11 tables with RLS; all table rows start empty; direct authenticated INSERT/UPDATE permissions intentionally gated.
- Applied migration `tfc_private_storage_buckets`: private buckets `tfc-client-documents` and `tfc-signed-applications` (25 MiB per file). No browser storage policies intentionally granted.
- Applied migrations `tfc_staging_least_privilege_grants` and `tfc_optimize_jwt_rls_policies`: verified no authenticated direct INSERT/UPDATE, no authenticated email-outbox read, and no app tables readable to anonymous clients. Supabase advisors now show **zero security, performance, or health warnings**.
- **Not yet completed**: Firebase Auth provider registration/claims; secure new-account provisioning; Firebase issuer restriction; storage ownership policies/authorization endpoints; email provider/webhook secrets; actual message/signature and lender submission endpoints; live CRM switchover and end-to-end tests. Legacy production Apps Script remains active and unchanged.
- The current default TFC GitHub branch does not contain a discoverable Firebase project ID in public code; retrieve this from the correct Firebase Console project and configure it privately.

## Verified project allocation (2026-12-12)
- **ONLY deploy TFC CRM migrations to** project `rhevzapnzfceecfwvicp` (`toronto-finance-company-ca`), region `ca-central-1`, organization `kbsawkcwhcecsmilsbcr`.
- Superseded US-East project `xhkknczntdsxmkwfyjwz` is **paused**. Do not re-enable or use for new TFC records. It has not been deleted.
- VFC project `wyejyzxecvvspdruryzh` is unrelated and must NEVER be touched.
- New CA project has been confirmed `ACTIVE_HEALTHY` with empty public tables and zero current Supabase security-scan warnings.
- Staging schema is NOT deployed yet; Firebase issuer and audience restrictions must be finalized before real client data is introduced.
- Quoted project creation cost: $0/month. Check any future tier upgrades/add-ons separately.


Status: **schema and Firebase bridge prepared**; NOT deployed, not connected to live TFC, and not connected to the VFC database.

## Boundary
- New, dedicated Toronto Finance Company Supabase project in `ca-central-1` (Canada Central).
- Existing VFC project must never be used for TFC records.
- Live TFC site stays on its current Apps Script endpoint until acceptance tests pass.
- Use existing TFC Firebase project; do not create duplicate user accounts.
- Users are authenticated by Firebase, with a signed `role=authenticated` claim.
- `tfc_role=admin` can only be granted using a trusted Firebase Admin SDK operation.
- Supabase stores Firebase UID as `text` (Firebase UIDs are not PostgreSQL UUIDs).

## Work that has been staged
- `schema/staging-schema.sql`: core CRM, messages, notifications, documents, signatures, lenders, audit and email-outbox tables, with restrictive initial RLS/default deny.
- `firebase-bridge.mjs`: Firebase ID token -> Supabase browser client adapter; not imported by production pages.
- No real user data, keys, SMTP credentials, server-side secrets or lender records committed.

## Setup required before schema can be applied
1. Create a **new TFC organization or confirm existing organization**. A new organization is preferable for separate billing. New project creation may incur a cost; explicit cost approval is required before creation.
2. Create a dedicated project named `toronto-finance-company` in `ca-central-1`, and verify healthy status.
3. Obtain TFC **Firebase project ID** and confirm its authorized domain list. Register the Firebase third-party Auth integration in the TFC Supabase dashboard.
4. Configure the signed Firebase `role: authenticated` custom claim (Admin SDK) for all new users and force ID-token refresh after claim assignment.
5. Add an issuer/audience restriction to RLS for the **exact TFC Firebase project ID** before any live records. Do not accept generic third-party JWT subjects.
6. Review schema and security with Supabase advisors; apply only to the new TFC project, not VFC. Prove one client cannot select another client's records, messages, documents, or signatures.
7. Create PRIVATE Storage buckets and upload/download authorization, plus a backend for secure PDF creation and signature-event writes.
8. Configure email provider with a verified TFC sending domain; record the sender and return-path. Do not put secrets in GitHub or browser.
9. Deploy a staging frontend with feature flag only. No production cutover before testing.

## Required email contract
- New signup: exactly one CRM application and exactly one admin email to `info@torontofinancecompany.com` for an idempotent signup event.
- Firebase handles verification and password-reset emails.
- **Save Client Update**: update CRM only; never enqueue an email.
- **Save & Send Email Update**: save once, queue the client email once.
- Admin message: persist once; notify client by email once (avoid including sensitive content).
- Client message: persist once; show admin bell notification, and email admin according to chosen alert policy.
- Signed application: PDF saved with tamper-evidence metadata and linked signature event BEFORE queuing the notification email.
- Lender submission: use exactly the admin-selected documents, ensure duplicate filenames cannot substitute for each other, log every successful/failed send.
- Email status states: queued, processing, accepted, delivered, failed, bounced. Treat `accepted` as provider acceptance, not guaranteed inbox delivery.
- Provider delivery webhooks must authenticate request signatures; use provider event IDs to deduplicate updates.
- Queued email jobs require secure server execution and bounded retry/backoff; do not email from the browser.

## Apps Script actions to replace (verified from current frontend)
| Action | Replacement |
|---|---|
| createAccount / sendSignupNotification | Trusted user-provisioning endpoint + email outbox |
| clientLogin, adminLogin | Firebase login + server-assigned role |
| getClient, adminList | Supabase RLS reads and admin APIs |
| adminUpdate, clientDecision | Transactions + audit trail |
| clientChatSend, adminChatSend | Messages + notification events |
| clientConfirmSignature, submitSignedApplication | Server PDF/signing workflow |
| uploadDocument, getDocuments | Private Storage + document metadata |
| adminEnsureDrive | Storage mapping / optional Drive compatibility |
| adminGetAudit | audit logs |
| adminListLenders, adminSaveLender, adminDeleteLender | lender directory, admin-only |
| adminSendLenderPackage, adminGetSubmissionDocuments | document selections and server-side email |

The Apps Script source still needs a separate full audit to capture any backend-only endpoints that frontend scanning cannot reveal.

## Release gates
1. Firebase email/password, email verification, password reset and Google login tested on mobile and desktop.
2. Two client accounts and one admin demonstrate correct RLS isolation; no cross-client reads.
3. New signup creates exactly one application and sends exactly one admin email.
4. Both admin Save buttons preserve no-email vs send-email behavior.
5. Chat, notifications, read state, bell limit 10, background updates tested; one row per client.
6. Signed PDF is viewable; signing evidence immutable; completion email sent once.
7. Lender attachment selection is correct with duplicate file names.
8. Failed email retries are bounded and logged; wrong email address surfaces failure.
9. Backup/restore and rollback to Apps Script tested; old backend not removed until after acceptance.

## Rollback
Switch only the staging flag / eventual client API endpoint; do not change live CRM storage until parity and consistency are verified. Keep the existing Apps Script deployment and its email triggers in service during staging. Never enable both old and new email senders for the same production event.
