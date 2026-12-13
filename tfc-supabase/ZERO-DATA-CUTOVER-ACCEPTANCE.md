# Toronto Finance Company — Zero-History CRM Migration Contract
Date: 2026-12-12. Scope: Toronto Finance Company only. Never change Vancouver Finance Company's project.

## Data decision
Owner confirmed no real client records exist in old CRM; test files only. Skip historical Sheets/Drive/application import. Remove synthetic staging demo records before production activation.

## Visual parity is mandatory
Keep existing production admin.html, admin.js, admin-extensions.js, client-dashboard.html, portal.css and every related styling and animation asset. No redesign, new navigation, changed carousel/swiping behavior, or changed iPhone layout. Separate admin-supabase-test.html is a diagnostic only, not the final product. Replace backend calls behind the identical original pages.

## Identity and ownership
Firebase project toronto-finance-company-auth; verified primary admin email info@torontofinancecompany.com; admin Firebase UID explicitly granted in server-only Supabase allowlist. All other signed-in users remain clients unless separately approved. Enforce ownership on every read and mutation; neither email strings alone nor browser claims grant admin.

## Full workflow parity before cutover
- Firebase email/password and Google login, verification/reset, mobile redirects and session persistence.
- Signup creates one application and sends exactly one admin email notification.
- Existing admin application list, client detail, search, filters, application edits, audit and document status.
- Save Client Update saves only. Save & Send Email Update saves and sends one email. Neither button may silently trigger the other behavior.
- Admin/client messages persist, notify their recipient, and send email alerts according to current workflows.
- Private Supabase Storage upload, preview and download; document folders intact; same filename files stay separate.
- Signed application preserves exact consent text/layout, authentic signer evidence, timestamp and immutable finalized PDF, stored before notification email.
- Lender submissions use only the specifically selected documents, log provider results, and never silently omit duplicate-named attachments.
- Notifications, unread bell, action required, approvals, status and email receipts retain their exact interface/behavior.

## Provider and validation
Email sending needs secure configured delivery provider, verified sender domain, dedupe, retry/backoff and verified webhook events; do not expose provider credentials in GitHub or browser. Staging email delivery currently disabled. E-sign and document workflow remain unimplemented in Supabase. Test two separate clients for authorization isolation, repeated submissions, negative cases, iPhone and desktop, complete file downloads, signed PDF and lender attachments. Keep old Apps Script for rollback and avoid double-sending on cutover.

## Deployment rules
Do not change the current production login/API until staging functional parity and user acceptance tests pass. No existing UI redesign. No historical data migration. No VFC modifications.