
create table public.tfc_marketing_unsubscribe_tokens(
 token_hash text primary key check(token_hash ~ '^[0-9a-f]{64}$'),
 subscriber_id uuid references public.tfc_marketing_subscribers(id) on delete cascade,
 request_id uuid references public.tfc_newsletter_signup_requests(id) on delete cascade,
 created_at timestamptz not null default now(),
 used_at timestamptz,
 check ((subscriber_id is not null) <> (request_id is not null))
);
alter table public.tfc_marketing_unsubscribe_tokens enable row level security;
revoke all on public.tfc_marketing_unsubscribe_tokens from public,anon,authenticated;
grant select,insert,update,delete on public.tfc_marketing_unsubscribe_tokens to service_role;
create index tfc_unsubscribe_token_subscriber_idx on public.tfc_marketing_unsubscribe_tokens(subscriber_id);
create index tfc_unsubscribe_token_request_idx on public.tfc_marketing_unsubscribe_tokens(request_id);
create function public.tfc_marketing_unsubscribe_by_hash(p_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare tok public.tfc_marketing_unsubscribe_tokens%rowtype;
declare signup public.tfc_newsletter_signup_requests%rowtype;
begin
 select * into tok from public.tfc_marketing_unsubscribe_tokens where token_hash=p_hash for update;
 if not found then return false; end if;
 if tok.used_at is not null then return true; end if;
 if tok.subscriber_id is not null then
   update public.tfc_marketing_subscribers set status='unsubscribed',unsubscribed_at=now()
   where id=tok.subscriber_id and status='subscribed';
 else
   select * into signup from public.tfc_newsletter_signup_requests where id=tok.request_id for update;
   if found then
     if signup.status='confirmed' then
       update public.tfc_marketing_subscribers set status='unsubscribed',unsubscribed_at=now()
       where email=signup.email and status='subscribed';
     elsif signup.status='pending' then
       update public.tfc_newsletter_signup_requests set status='suppressed' where id=signup.id;
     end if;
   end if;
 end if;
 update public.tfc_marketing_unsubscribe_tokens set used_at=now() where token_hash=p_hash;
 return true;
end $$;
revoke all on function public.tfc_marketing_unsubscribe_by_hash(text) from public,anon,authenticated;
grant execute on function public.tfc_marketing_unsubscribe_by_hash(text) to service_role;
comment on table public.tfc_marketing_unsubscribe_tokens is 'Opaque server-generated hashed unsubscribe tokens; only a deliberate POST changes marketing consent. No operational account changes.';
