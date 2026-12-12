-- Toronto Finance Company staging schema, revision 1.
-- Applied to dedicated Canadian TFC staging project rhevzapnzfceecfwvicp.
-- Firebase third-party Auth remains unconfigured; no real client data may be introduced yet.
-- Intentionally no direct public writes to signatures, email_outbox, or lender submissions.
-- Firebase UID is TEXT, not UUID. Authorization claims are set by Firebase Admin SDK.
begin;
create extension if not exists pgcrypto;
create table public.tfc_profiles (
  firebase_uid text primary key,
  email text not null,
  display_name text,
  created_at timestamptz not null default now()
);
create table public.tfc_applications (
  id uuid primary key default gen_random_uuid(),
  application_ref text not null unique,
  client_uid text not null references public.tfc_profiles(firebase_uid),
  client_name text not null,
  client_email text not null,
  business_name text,
  phone text,
  requested_amount numeric(14,2),
  status text not null default 'Account Created',
  application_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tfc_applications_owner_idx on public.tfc_applications(client_uid, created_at desc);
create table public.tfc_messages (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.tfc_applications(id),
  author_uid text not null,
  sender_role text not null check(sender_role in ('client','admin')),
  body text not null check(length(trim(body)) between 1 and 20000),
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique(application_id, idempotency_key)
);
create index tfc_messages_by_application_idx on public.tfc_messages(application_id, created_at desc);
create table public.tfc_notifications (
  id uuid primary key default gen_random_uuid(),
  application_id uuid references public.tfc_applications(id),
  recipient_uid text not null,
  event_type text not null,
  title text not null,
  event_key text not null unique,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index tfc_notifications_recipient_idx on public.tfc_notifications(recipient_uid, is_read, created_at desc);
create table public.tfc_documents (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.tfc_applications(id),
  category text not null,
  storage_path text not null unique,
  original_name text not null,
  mime_type text,
  size_bytes bigint check(size_bytes >= 0),
  sha256 text,
  uploaded_by_uid text,
  created_at timestamptz not null default now()
);
create table public.tfc_signature_events (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.tfc_applications(id),
  signer_uid text not null,
  event_type text not null,
  signed_pdf_document_id uuid references public.tfc_documents(id),
  evidence jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table public.tfc_lenders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  submission_email text,
  guidelines jsonb not null default '{}'::jsonb,
  active boolean not null default true
);
create table public.tfc_lender_submissions (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.tfc_applications(id),
  lender_id uuid references public.tfc_lenders(id),
  selected_document_ids uuid[] not null default '{}',
  submission_status text not null default 'queued',
  external_message_id text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
create table public.tfc_email_outbox (
  id uuid primary key default gen_random_uuid(),
  application_id uuid references public.tfc_applications(id),
  event_key text not null unique,
  event_type text not null,
  recipient_email text not null,
  template_key text not null,
  template_data jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check(status in ('queued','processing','accepted','delivered','failed','bounced')),
  attempts integer not null default 0,
  provider_message_id text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tfc_email_outbox_retry_idx on public.tfc_email_outbox(status, created_at);
create table public.tfc_email_events (
  id uuid primary key default gen_random_uuid(),
  outbox_id uuid not null references public.tfc_email_outbox(id),
  provider_event_id text unique,
  event_type text not null,
  event_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table public.tfc_audit_logs (
  id bigint generated always as identity primary key,
  application_id uuid references public.tfc_applications(id),
  actor_uid text,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Enable RLS on ALL public tables, including backend-only ones.
alter table public.tfc_profiles enable row level security;
alter table public.tfc_applications enable row level security;
alter table public.tfc_messages enable row level security;
alter table public.tfc_notifications enable row level security;
alter table public.tfc_documents enable row level security;
alter table public.tfc_signature_events enable row level security;
alter table public.tfc_lenders enable row level security;
alter table public.tfc_lender_submissions enable row level security;
alter table public.tfc_email_outbox enable row level security;
alter table public.tfc_email_events enable row level security;
alter table public.tfc_audit_logs enable row level security;

-- The Firebase Admin SDK alone sets 'tfc_role' custom claims; never trust
-- user_metadata or a role field submitted by the browser.
-- Firebase third-party integration rejects unconfigured issuers on hosted Supabase.
-- Additional issuer/audience restrictions should be applied once the Firebase
-- project ID is known, before enabling access to real client data.
create policy tfc_profile_read on public.tfc_profiles for select to authenticated
 using(firebase_uid = (select auth.jwt()->>'sub') or (select auth.jwt()->>'tfc_role') = 'admin');
create policy tfc_app_read on public.tfc_applications for select to authenticated
 using(client_uid = (select auth.jwt()->>'sub') or (select auth.jwt()->>'tfc_role') = 'admin');
create policy tfc_messages_read on public.tfc_messages for select to authenticated
 using(exists(select 1 from public.tfc_applications a where a.id=application_id));
create policy tfc_messages_client_write on public.tfc_messages for insert to authenticated
 with check(sender_role='client' and author_uid=(select auth.jwt()->>'sub')
   and exists(select 1 from public.tfc_applications a where a.id=application_id and a.client_uid=(select auth.jwt()->>'sub')));
create policy tfc_notifications_read on public.tfc_notifications for select to authenticated
 using(recipient_uid=(select auth.jwt()->>'sub') or (select auth.jwt()->>'tfc_role')='admin');
create policy tfc_notifications_update on public.tfc_notifications for update to authenticated
 using(recipient_uid=(select auth.jwt()->>'sub') or (select auth.jwt()->>'tfc_role')='admin')
 with check(recipient_uid=(select auth.jwt()->>'sub') or (select auth.jwt()->>'tfc_role')='admin');
create policy tfc_documents_read on public.tfc_documents for select to authenticated
 using(exists(select 1 from public.tfc_applications a where a.id=application_id));
create policy tfc_signatures_read on public.tfc_signature_events for select to authenticated
 using(exists(select 1 from public.tfc_applications a where a.id=application_id));
create policy tfc_lenders_read on public.tfc_lenders for select to authenticated
 using((select auth.jwt()->>'tfc_role')='admin');
create policy tfc_lender_submissions_read on public.tfc_lender_submissions for select to authenticated
 using((select auth.jwt()->>'tfc_role')='admin');
create policy tfc_audit_read on public.tfc_audit_logs for select to authenticated
 using((select auth.jwt()->>'tfc_role')='admin');

-- Only profiles, applications, messages, notifications and documents are
-- exposed to authenticated users at this stage. All privileged mutations and
-- file operations must use carefully authorized server functions.
revoke all on public.tfc_profiles,public.tfc_applications,public.tfc_messages,
 public.tfc_notifications,public.tfc_documents,public.tfc_signature_events,
 public.tfc_lenders,public.tfc_lender_submissions,public.tfc_email_outbox,
 public.tfc_email_events,public.tfc_audit_logs from anon;
grant usage on schema public to authenticated;
grant select on public.tfc_profiles,public.tfc_applications,public.tfc_messages,
 public.tfc_notifications,public.tfc_documents,public.tfc_signature_events,
 public.tfc_lenders,public.tfc_lender_submissions,public.tfc_audit_logs to authenticated;
-- Direct client writes remain disabled until Firebase issuer and user onboarding are verified.
-- Server-side workflows will perform controlled writes after provider setup.
commit;
