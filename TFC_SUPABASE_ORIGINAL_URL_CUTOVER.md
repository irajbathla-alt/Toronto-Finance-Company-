# Toronto Finance Company — Firebase/Supabase cutover (original URLs)

**Cutover status: NOT LIVE.** Changes in this feature branch are a reviewable release candidate only. Do not publish or merge until browser, hosting, security, and workflow acceptance gates pass. Never migrate or use Vancouver Finance Company infrastructure/data.

## Non-negotiable public URL contract

| Customer action | Permanent URL |
| --- | --- |
| Homepage and Apply Now CTA | `https://torontofinancecompany.com/` (Apply Now stays `/apply.html`) |
| Apply / create an account | `https://torontofinancecompany.com/apply.html` |
| Log in (email/password and Google) | `https://torontofinancecompany.com/login.html` |
| Email verification return | `https://torontofinancecompany.com/verify-email.html` |
| Existing client dashboard | `https://torontofinancecompany.com/client-dashboard.html` |
| Admin CRM | `https://torontofinancecompany.com/admin.html` |

No staged `-supabase` or `-v2` suffixes should appear in user-facing navigation after cutover. Preserve the homepage, original dashboard/card/swipe experience, and existing PDFs/design.

## Architecture

- Identity: Firebase Authentication (email/password + Google; stable Firebase UID for the same client).
- Data: Canadian Supabase project `rhevzapnzfceecfwvicp`, isolated from VFC.
- Browser: original HTML URLs load `tfc-stage-config.js`, `tfc-client-parity-bridge-v4.js`, and `tfc-admin-parity-bridge.js`. No service-role key is shipped to the client.
- Backend: secured `tfc-crm-staging` Edge Function; server-side Firebase authorization. Source is tracked in `tfc-supabase/functions/tfc-crm-staging/index.ts` in THIS branch.
- Documents: private `tfc-client-documents` and `tfc-signed-applications` buckets; signed intent/receipt and audit records retained. Client-name / TFC-reference folder paths.
- New application references: server-generated `TFC-000001`, `TFC-000002`, etc. Older signed evidence/reference IDs must not be silently renamed.
- Admin list: sorted by `created_at DESC`; Google signup uses Google display name, and a mobile business/phone popup saves `business_name` and `phone` on the owned record.
- Client chat: optimistic message reconciles to the persisted idempotency key; retry never creates duplicates.

## Acceptance gates (all mandatory before production switch)

| Area | Required checks | Gate |
| --- | --- | --- |
| Hosting | Identify actual publishing branch/provider, verify custom domain and HTTP 200 for **every original URL** | **OPEN** |
| Identity | Email signup → verification → dashboard, Google signup without form prefill, first-login business/phone popup, login again/logout, account separation, admin denial | **OPEN** |
| CRM | One client/one canonical record, TFC sequential ID, newest signup at top, edit/sync business and phone, status changes and approvals | **OPEN** |
| Apply Now | Homepage/nav/mobile/eligibility CTA → original `apply.html` → verified client → correct `client-dashboard.html?apply=1` | **OPEN** |
| E-sign and docs | Browser-generated PDF, consent, signature receipt, folder, multiple documents/folder previews, admin access, signed PDF name, mobile/iPhone | **OPEN** |
| Messages and notifications | One send → one client bubble + one saved row + one admin thread/bell; retry idempotency; client/admin messages | **OPEN** |
| Lender packages | Select documents across folders, same-name files, preview/download, send lender email with all attachments; audit | **OPEN** |
| Outbound emails | Verify TFC sender/domain, transactional provider, actual signup/status/chat/approval delivery and failure/retry handling | **BLOCKED: dispatcher not yet active** |
| Security | Verify server-side Firebase UID, admin-only mutations, private downloads, other-client access rejection, RLS/role grants, full Supabase advisors | **OPEN** |
| Reliability | iPhone Safari and Android Chrome, slow network, repeated login/Google redirect, double taps, no approval flicker, no loss of swipe animations | **OPEN** |
| Migration integrity | Record IDs, audit, signed evidence, folder names, rollback before any client data moves | **OPEN** |

The static CI check `node scripts/check-tfc-supabase-cutover.mjs` is **necessary but not sufficient**. A green static check does not prove that OAuth, email, browser state, deployment, or the lender submission workflow work.

## Deployment discrepancy and rollback

A prior attempt produced 404 staging URLs despite committed files. Do **not** assume that pushing to `main` publishes the site: independently verify GitHub Pages source, hosting configuration and domain routing. `gh-pages` currently contains a separate diagnostic homepage, and no publication source has been conclusively established using the available tools.

Before cutover, save a tagged production commit and verify asset paths. The rollback is to redeploy the preserved production commit with the original Apps Script pages **without deleting or renaming any Supabase rows/files**. Decide and test how in-flight clients are reconciled before any rollback is used.

## Important limitations in the release candidate

- Supabase staging email outbox queues events; a live transactional email sender has **not** been validated. Do not claim email notifications work.
- The current staging admin is not yet regression-verified for full lender email packaging and all broker workflows.
- The site/domain could not be reached for authoritative end-to-end HTTP testing in the current tool environment.
- The existing production site on `main` has intentionally **not** been changed by this cutover branch.

## Release procedure

1. Confirm host + deploy pipeline from provider settings, stage under a **verified preview domain**.
2. Run automated static checks and device-specific browser acceptance tests, with disposable test identities/data.
3. Resolve all blockers above, especially email dispatcher, selected-doc lender packages and real HTTP 200 routes.
4. Capture a rollback checkpoint and approve a controlled production deployment of original filenames.
5. Monitor auth/Edge logs, signups, uploads and message delivery; only declare migration complete after real end-to-end proof.
