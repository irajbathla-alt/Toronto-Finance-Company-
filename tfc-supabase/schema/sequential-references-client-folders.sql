-- Toronto Finance Company: sequential human-readable IDs and permanent private client folders.
-- Applied to Canadian Supabase staging project on 2026-12-12.
-- Keep existing signed application references and object keys unchanged for evidence integrity.
create sequence if not exists public.tfc_application_reference_seq as bigint start with 1 increment by 1 minvalue 1 cache 1;
revoke all on sequence public.tfc_application_reference_seq from public,anon,authenticated;
alter table public.tfc_applications add column if not exists client_folder_path text;
alter table public.tfc_applications add column if not exists client_submission_key text;
create unique index if not exists tfc_application_client_submission_unique
 on public.tfc_applications(client_uid,client_submission_key) where client_submission_key is not null;

create or replace function public.tfc_private_client_folder(p_client_name text,p_application_ref text)
returns text language sql immutable set search_path=public as $$
 select coalesce(nullif(left(trim(regexp_replace(coalesce(p_client_name,''), '[^[:alnum:] _-]+', '', 'g')),90),''),
 'Client')||'/'||p_application_ref
$$;
revoke all on function public.tfc_private_client_folder(text,text) from public,anon,authenticated;
grant execute on function public.tfc_private_client_folder(text,text) to service_role;

create or replace function public.tfc_assign_reference_and_folder()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if tg_op='INSERT' then
  new.application_ref:='TFC-'||lpad(nextval('public.tfc_application_reference_seq')::text,6,'0');
 end if;
 if new.client_folder_path is null or trim(new.client_folder_path)='' then
  new.client_folder_path:=public.tfc_private_client_folder(new.client_name,new.application_ref);
 end if;
 return new;
end $$;
revoke all on function public.tfc_assign_reference_and_folder() from public,anon,authenticated;
drop trigger if exists tfc_assign_reference_and_folder_before_insert on public.tfc_applications;
create trigger tfc_assign_reference_and_folder_before_insert before insert on public.tfc_applications
for each row execute function public.tfc_assign_reference_and_folder();

update public.tfc_applications
set client_folder_path=public.tfc_private_client_folder(client_name,application_ref)
where client_folder_path is null;

-- First-login RPC uses the trigger-generated application_ref, never a browser UUID.
-- See current server function in the applied migration; refresh the cumulative
-- function snapshot before using it for a fresh environment.
