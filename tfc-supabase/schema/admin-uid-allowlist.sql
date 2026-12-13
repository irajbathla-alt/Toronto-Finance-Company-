-- Applied in TFC Canadian Supabase project only (2026-12-12).
-- Administrators require a verified Firebase ID token AND an explicitly
-- authorized Firebase UID. Never auto-grant by email, client claims, or sign-up.
create table if not exists public.tfc_admin_access (
  firebase_uid text primary key,
  email text not null check (email = 'info@torontofinancecompany.com'),
  enabled boolean not null default true,
  granted_at timestamptz not null default now(),
  granted_by text not null default 'manual_admin_verification',
  constraint tfc_admin_uid_valid check(length(firebase_uid) between 1 and 128)
);
alter table public.tfc_admin_access enable row level security;
revoke all on public.tfc_admin_access from public, anon, authenticated;
comment on table public.tfc_admin_access is
'Service-role only allowlist of manually verified Firebase admin UIDs for Toronto Finance Company. No public RLS grants.';

-- Privileged manual provisioning ONLY after securely confirming that a
-- Firebase UID belongs to the verified business administrator:
-- insert into public.tfc_admin_access(firebase_uid,email,granted_by)
-- values ('VERIFIED_FIREBASE_UID','info@torontofinancecompany.com','operator_verified');
-- The above is documentation, NOT executed automatically.
