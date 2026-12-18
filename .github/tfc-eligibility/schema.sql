
create table public.tfc_eligibility_inquiries(
 id uuid primary key,
 business_name text not null check(length(business_name) between 1 and 180),
 client_name text not null check(length(client_name) between 1 and 160),
 email text not null check(length(email) between 3 and 254 and email=lower(email)),
 phone text not null check(length(phone) between 3 and 60),
 assessment jsonb not null check(jsonb_typeof(assessment)='object'),
 payload_hash text not null check(length(payload_hash)=64),
 consent_text text not null,
 status text not null default 'new' check(status in ('new','reviewed')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by text
);
alter table public.tfc_eligibility_inquiries enable row level security;
revoke all on table public.tfc_eligibility_inquiries from public,anon,authenticated;
grant select,insert,update,delete on table public.tfc_eligibility_inquiries to service_role;
create index tfc_eligibility_created_idx on public.tfc_eligibility_inquiries(created_at desc);
create index tfc_eligibility_email_idx on public.tfc_eligibility_inquiries(email,created_at desc);
create index tfc_eligibility_new_idx on public.tfc_eligibility_inquiries(created_at desc) where status='new';
create function public.tfc_record_eligibility(p_id uuid,p_business text,p_name text,p_email text,p_phone text,p_assessment jsonb,p_hash text,p_consent text)
returns text language plpgsql security invoker set search_path='' as $$
declare previous text;
begin
 perform pg_catalog.pg_advisory_xact_lock(67428110);
 select payload_hash into previous from public.tfc_eligibility_inquiries where id=p_id;
 if found then return case when previous=p_hash then 'duplicate' else 'conflict' end; end if;
 if (select count(*) from public.tfc_eligibility_inquiries where email=p_email and created_at>now()-interval '1 hour')>=3
 or (select count(*) from public.tfc_eligibility_inquiries where created_at>now()-interval '1 hour')>=120 then return 'rate_limited'; end if;
 insert into public.tfc_eligibility_inquiries(id,business_name,client_name,email,phone,assessment,payload_hash,consent_text)
 values(p_id,p_business,p_name,p_email,p_phone,p_assessment,p_hash,p_consent);
 return 'created';
end $$;
revoke all on function public.tfc_record_eligibility(uuid,text,text,text,text,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.tfc_record_eligibility(uuid,text,text,text,text,jsonb,text,text) to service_role;
comment on table public.tfc_eligibility_inquiries is 'Explicitly submitted financing inquiries only. The assessment is client-side preliminary and unverified, not an approval or an application; never an automatic marketing opt-in.';
