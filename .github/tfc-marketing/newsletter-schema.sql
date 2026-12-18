
create table public.tfc_newsletter_settings (
 id boolean primary key default true check(id),
 legal_name text not null default '',
 mailing_address text not null default '',
 enabled boolean not null default false,
 check (not enabled or (length(trim(legal_name))>=3 and length(trim(mailing_address))>=10))
);
insert into public.tfc_newsletter_settings(id) values(true);
create table public.tfc_newsletter_signup_requests (
 id uuid primary key default gen_random_uuid(),
 email text not null check(email=lower(email) and length(email)<=254),
 token_hash text not null unique check(length(token_hash)=64),
 consent_text text not null check(length(consent_text) between 1 and 1000),
 consent_version text not null,
 source text not null check(length(source)<=200),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '24 hours',
 status text not null default 'pending' check(status in ('pending','confirmed','failed','suppressed')),
 confirmed_at timestamptz
);
alter table public.tfc_newsletter_settings enable row level security;
alter table public.tfc_newsletter_signup_requests enable row level security;
revoke all on table public.tfc_newsletter_settings,public.tfc_newsletter_signup_requests from public,anon,authenticated;
grant select,insert,update,delete on table public.tfc_newsletter_settings,public.tfc_newsletter_signup_requests to service_role;
create index tfc_newsletter_request_time_idx on public.tfc_newsletter_signup_requests(created_at);
create index tfc_newsletter_request_email_time_idx on public.tfc_newsletter_signup_requests(email,created_at desc);
create function public.tfc_newsletter_claim_request(p_email text,p_hash text,p_consent text,p_version text,p_source text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid;
begin
 perform pg_catalog.pg_advisory_xact_lock(67428109);
 if not exists(select 1 from public.tfc_newsletter_settings where id=true and enabled) then return null; end if;
 if exists(select 1 from public.tfc_marketing_subscribers where email=p_email) then return null; end if;
 if exists(select 1 from public.tfc_newsletter_signup_requests where email=p_email and created_at>now()-interval '24 hours') then return null; end if;
 if (select count(*) from public.tfc_newsletter_signup_requests where created_at>now()-interval '1 hour')>=12
 or (select count(*) from public.tfc_newsletter_signup_requests where created_at>now()-interval '24 hours')>=40 then return null; end if;
 insert into public.tfc_newsletter_signup_requests(email,token_hash,consent_text,consent_version,source)
 values(p_email,p_hash,p_consent,p_version,p_source) returning id into v_id;
 return v_id;
end $$;
revoke all on function public.tfc_newsletter_claim_request(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.tfc_newsletter_claim_request(text,text,text,text,text) to service_role;
create function public.tfc_newsletter_confirm_request(p_hash text)
returns text language plpgsql security invoker set search_path='' as $$
declare req public.tfc_newsletter_signup_requests%rowtype;
declare new_id uuid;
begin
 select * into req from public.tfc_newsletter_signup_requests where token_hash=p_hash for update;
 if not found then return 'invalid'; end if;
 if req.status='confirmed' then
   if exists(select 1 from public.tfc_marketing_subscribers where email=req.email and status='subscribed') then return 'confirmed'; end if;
   return 'suppressed';
 end if;
 if req.status='suppressed' then return 'suppressed'; end if;
 if req.status<>'pending' or req.expires_at<=now() then return 'invalid'; end if;
 if not exists(select 1 from public.tfc_newsletter_settings where id=true and enabled) then return 'disabled'; end if;
 insert into public.tfc_marketing_subscribers(email,name,audience,consent_note,consent_at,recorded_by)
 values(req.email,'','subscriber',left('Website double opt-in; source: '||req.source||'; consent: '||req.consent_text||'; version: '||req.consent_version||'; requested: '||req.created_at::text,1000),now(),'website-double-opt-in')
 on conflict(email) do nothing returning id into new_id;
 if new_id is null then
   update public.tfc_newsletter_signup_requests set status='suppressed',confirmed_at=now() where id=req.id;
   if exists(select 1 from public.tfc_marketing_subscribers where email=req.email and status='subscribed') then return 'confirmed'; end if;
   return 'suppressed';
 end if;
 update public.tfc_newsletter_signup_requests set status='confirmed',confirmed_at=now() where id=req.id;
 return 'confirmed';
end $$;
revoke all on function public.tfc_newsletter_confirm_request(text) from public,anon,authenticated;
grant execute on function public.tfc_newsletter_confirm_request(text) to service_role;
comment on table public.tfc_newsletter_signup_requests is 'Private opt-in request and confirmation audit; no marketing subscriber created until confirmation via unique, time-limited token.';
comment on table public.tfc_marketing_subscribers is 'Documented express marketing consent, administrator-recorded or website double opt-in. Never automatically populated from CRM. No bulk sending enabled.';
