-- Colorbenz ID Cards — Team members (direct staff creation + invitations)
--
-- Accounts are created server-side with the service-role admin API because
-- public sign-up is disabled on the Colorbenz self-hosted Supabase.

-- Optional display name captured when inviting a company admin.
alter table public.company_admin_invitations
  add column if not exists full_name text not null default '';

-- Fast lookup of pending invitations per org + email.
create index if not exists idx_company_admin_invites_org_email_status
  on public.company_admin_invitations(organization_id, lower(email), status);

-- Backfill profiles for any auth users created before the profile trigger
-- existed, so staff lookups by email always find them.
insert into public.profiles (id, email, full_name)
select
  u.id,
  lower(coalesce(u.email, '')),
  coalesce(u.raw_user_meta_data ->> 'full_name', '')
from auth.users u
where u.email is not null
  and not exists (select 1 from public.profiles p where p.id = u.id)
on conflict do nothing;
