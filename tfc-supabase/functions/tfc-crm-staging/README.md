# TFC Firebase staging API – integration test checklist

**Deployment:** Canadian Supabase project `rhevzapnzfceecfwvicp`, function `tfc-crm-staging` (deployed, not connected to live website).

**Endpoint:** `https://rhevzapnzfceecfwvicp.supabase.co/functions/v1/tfc-crm-staging`

## Security contract
- API requires cryptographically verified Firebase ID token from **toronto-finance-company-auth**, fetched from `Authorization: Bearer <Firebase ID token>`.
- Firebase ID tokens are accepted by this server-side gateway **without** a `role: authenticated` custom claim; verified email is required to register or open an application. Direct browser-to-Supabase table access remains disabled, and would require the role claim.
- Admin access comes only from Firebase Admin SDK-assigned `tfc_role: admin`. No browser endpoint grants this role.
- JWT signature checked with Google's published Firebase signing JWKS; issuer and audience fixed; RS256 only.
- The Edge Function runs with `verify_jwt:false` **because it independently verifies Firebase tokens cryptographically** using `jose`. It does not accept unsigned or decoded-only JWTs.
- CORS accepts only `https://torontofinancecompany.com` as a browser origin; CORS is not an authentication mechanism. Other origins and all missing/invalid bearer tokens are rejected for protected endpoints.
- Staging does not send email, send lender submissions, accept documents, modify signing files, or change production UI.

## Supported routes
| Method / route | Purpose |
|---|---|
| GET `/health` | Public staging service status; no client data |
| GET `/me` | Verify a real Firebase token and return caller identity |
| POST `/profile` | Register a verified Firebase user into TFC staging profiles |
| GET `/applications` | List own applications (admin sees all) |
| POST `/applications` | Create own application with idempotency via client-generated `TFC-<v4 uuid>` |

## Test plan
1. Ensure Third-Party Auth Firebase project `toronto-finance-company-auth` is enabled in TFC Supabase Auth UI.
2. Use an existing Firebase Authentication test user. **No Cloud Functions or Firebase Admin role claim is required for this gateway test.**
3. Refresh the user's ID token via `await firebaseAuth.currentUser.getIdToken(true)`.
4. Call GET `/me` with `Authorization: Bearer <token>`. Expect `ok:true` and matching UID even when `role` claim is absent.
5. Call POST `/profile`. Expect `ok:true`; expect HTTP 403 if the user's email is unverified.
6. Call GET `/applications` using a test account. Expect no other client's records.
7. Call POST `/applications` with a new client-generated `TFC-<UUIDv4>` ref. Expect HTTP 201, no email sent.
8. Retry identical payload; expect HTTP 200 and same application ID.
9. Repeat with a second user. Both should see only their own applications.
10. Check 401 for absent/invalid/expired token, 403 for unverified email, and denied access from a different Firebase project.
11. Run Supabase security/performance/health checks and inspect Edge Function logs for boot failures.
12. Clean up staging test records before cutover. **No production apps or users should be migrated until email and PDF workflows are verified.**

## Outstanding dependencies
- A real Firebase account test is not possible from current Supabase/GitHub connectors alone; Firebase Admin access and a signed ID token from a user session are required.
- Firebase role-claim provisioning helper is committed as `../firebase-admin-claims.mjs`, **not deployed or needed for the gateway path**. Direct Supabase Data API use would require claim provisioning later. Do not use browser code to set privileged claims.
- Gmail/transactional mail provider credentials and an authenticated event worker are still required. No user-facing email is sent from staging.
- Secure upload/download, PDF signature processing, client/admin message and approval features must be implemented and QA tested before production cutover.

## Rollback
Function is unreferenced by the live website. Deleting or disabling it does not affect existing Apps Script CRM and mail.
