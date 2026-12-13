-- Toronto Finance Company Canadian Supabase only.
-- Reproducible Phase 3 schema additions, after base schema and admin allowlist.
-- Run BEFORE phase3-function-snapshot.sql.
alter table public.tfc_documents
  add column if not exists document_label text,
  add column if not exists document_note text;
update public.tfc_documents set document_label=original_name where document_label is null;
create index if not exists tfc_documents_app_date on public.tfc_documents(application_id,created_at desc);

create table if not exists public.tfc_upload_intents(
 id uuid primary key default gen_random_uuid(),
 application_id uuid not null references public.tfc_applications(id),
 created_by_uid text not null,storage_path text not null unique,
 category text not null,original_name text not null,mime_type text not null,
 declared_size bigint not null check(declared_size between 1 and 26214400),
 expires_at timestamptz not null default (now()+interval '30 minutes'),
 completed_at timestamptz,created_at timestamptz not null default now(),
 document_label text,document_note text);
alter table public.tfc_upload_intents enable row level security;
revoke all on public.tfc_upload_intents from public,anon,authenticated;
create index if not exists tfc_upload_intents_app_idx on public.tfc_upload_intents(application_id,created_at desc);

create table if not exists public.tfc_signature_upload_intents(
 id uuid primary key default gen_random_uuid(),
 application_id uuid not null references public.tfc_applications(id),
 signer_uid text not null,document_id text not null,storage_path text not null unique,
 signed_name text not null,signer_name text not null,
 signature_method text not null check(signature_method in ('typed','drawn')),
 consent_accepted boolean not null check(consent_accepted=true),
 consent_version text not null,declared_size bigint not null check(declared_size between 1024 and 26214400),
 started_at timestamptz not null default now(),
 expires_at timestamptz not null default(now()+interval '30 minutes'),
 completed_at timestamptz,signature_event_id uuid,signed_document_id uuid,
 unique(application_id,document_id));
alter table public.tfc_signature_upload_intents enable row level security;
revoke all on public.tfc_signature_upload_intents from public,anon,authenticated;
create index if not exists tfc_signature_upload_intents_app_idx on public.tfc_signature_upload_intents(application_id,started_at desc);

create table if not exists public.tfc_client_decision_events(
 id uuid primary key default gen_random_uuid(),
 application_id uuid not null references public.tfc_applications(id),
 client_uid text not null,decision text not null
  check(decision in ('Proceed','Request More Information')),
 note text not null default '',idempotency_key text not null,
 created_at timestamptz not null default now(),
 unique(application_id,idempotency_key));
alter table public.tfc_client_decision_events enable row level security;
revoke all on public.tfc_client_decision_events from public,anon,authenticated;

alter table public.tfc_email_outbox add column if not exists next_attempt_at timestamptz not null default now();
alter table public.tfc_email_outbox add column if not exists processing_started_at timestamptz;
create index if not exists tfc_email_dispatch_due_idx on public.tfc_email_outbox(next_attempt_at,created_at)
 where status in ('queued','failed');

-- Functions are defined in phase3-function-snapshot.sql. Register triggers afterwards.
drop trigger if exists tfc_queue_new_application_email on public.tfc_applications;
create trigger tfc_queue_new_application_email after insert on public.tfc_applications
 for each row execute function public.tfc_queue_signup_notification();
drop trigger if exists tfc_queue_message_email on public.tfc_messages;
create trigger tfc_queue_message_email after insert on public.tfc_messages
 for each row execute function public.tfc_queue_message_email();
drop trigger if exists tfc_queue_signed_pdf_email on public.tfc_signature_events;
create trigger tfc_queue_signed_pdf_email after insert on public.tfc_signature_events
 for each row execute function public.tfc_queue_signed_pdf_email();

-- Buckets remain private and provisioned separately by baseline schema.
-- Staging jobs must remain staging_only=true; dispatcher intentionally ignores them.
