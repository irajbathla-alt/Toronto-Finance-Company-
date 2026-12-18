
create table public.tfc_marketing_campaigns (
 id uuid primary key default gen_random_uuid(),
 subject text not null check (length(subject) between 1 and 160),
 content jsonb not null check (jsonb_typeof(content)='object'),
 created_by text not null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table public.tfc_marketing_subscribers (
 id uuid primary key default gen_random_uuid(),
 email text not null unique check(email=lower(email) and length(email)<=254),
 name text not null default '' check(length(name)<=160),
 audience text not null check(audience in ('client','broker','subscriber')),
 consent_note text not null check(length(consent_note) between 1 and 1000),
 consent_at timestamptz not null,
 status text not null default 'subscribed' check(status in ('subscribed','unsubscribed')),
 recorded_by text not null,
 created_at timestamptz not null default now(),
 unsubscribed_at timestamptz
);
create table public.tfc_marketing_tests (
 id uuid primary key default gen_random_uuid(),
 campaign_id uuid not null references public.tfc_marketing_campaigns(id),
 created_by text not null,
 time_slot bigint not null,
 status text not null default 'sending' check(status in ('sending','accepted','failed')),
 created_at timestamptz not null default now(),
 unique(created_by,time_slot)
);
alter table public.tfc_marketing_campaigns enable row level security;
alter table public.tfc_marketing_subscribers enable row level security;
alter table public.tfc_marketing_tests enable row level security;
revoke all on table public.tfc_marketing_campaigns,public.tfc_marketing_subscribers,public.tfc_marketing_tests from anon,authenticated,public;
grant select,insert,update,delete on table public.tfc_marketing_campaigns,public.tfc_marketing_subscribers,public.tfc_marketing_tests to service_role;
create index tfc_marketing_tests_campaign_idx on public.tfc_marketing_tests(campaign_id);
comment on table public.tfc_marketing_subscribers is 'Administrator-recorded express marketing consent only. Never populated from CRM automatically. No customer campaign sending in initial release.';
