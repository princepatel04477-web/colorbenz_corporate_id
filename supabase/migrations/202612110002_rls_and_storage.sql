-- Colorbenz ID Cards — Phase 1 Row-Level Security & Private Storage Policies

-- ---------------------------------------------------------------------------
-- Helper authorization functions
-- ---------------------------------------------------------------------------
create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and is_platform_admin = true
  );
$$;

create or replace function public.is_org_admin(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.organization_memberships
    where organization_id = target_org_id
      and user_id = auth.uid()
      and status = 'active'
      and role = 'company_admin'
  );
$$;

create or replace function public.can_access_org(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_platform_admin() or public.is_org_admin(target_org_id);
$$;

create or replace function public.try_parse_uuid(input text)
returns uuid
language plpgsql
immutable
as $$
begin
  return input::uuid;
exception when others then
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Enable RLS on every tenant & platform table
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.company_admin_invitations enable row level security;
alter table public.employees enable row level security;
alter table public.templates enable row level security;
alter table public.template_versions enable row level security;
alter table public.invites enable row level security;
alter table public.submissions enable row level security;
alter table public.review_jobs enable row level security;
alter table public.issued_cards enable row level security;

-- ---------------------------------------------------------------------------
-- Profiles
-- ---------------------------------------------------------------------------
create policy "profiles_select_self_or_platform"
  on public.profiles for select
  using (id = auth.uid() or public.is_platform_admin());

create policy "profiles_update_self"
  on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid());

-- ---------------------------------------------------------------------------
-- Organizations
-- ---------------------------------------------------------------------------
create policy "organizations_select_scoped"
  on public.organizations for select
  using (public.can_access_org(id));

create policy "organizations_insert_platform_admin"
  on public.organizations for insert
  with check (public.is_platform_admin());

create policy "organizations_update_platform_admin"
  on public.organizations for update
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Organization Memberships
-- ---------------------------------------------------------------------------
create policy "memberships_select_scoped"
  on public.organization_memberships for select
  using (public.can_access_org(organization_id) or user_id = auth.uid());

create policy "memberships_insert_platform_admin"
  on public.organization_memberships for insert
  with check (public.is_platform_admin());

create policy "memberships_update_platform_admin"
  on public.organization_memberships for update
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Company Admin Invitations
-- ---------------------------------------------------------------------------
create policy "company_admin_invites_select_scoped"
  on public.company_admin_invitations for select
  using (public.can_access_org(organization_id));

create policy "company_admin_invites_insert_platform_admin"
  on public.company_admin_invitations for insert
  with check (public.is_platform_admin());

create policy "company_admin_invites_update_platform_admin"
  on public.company_admin_invitations for update
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Employees (org-scoped)
-- ---------------------------------------------------------------------------
create policy "employees_select_scoped"
  on public.employees for select
  using (public.can_access_org(organization_id));

create policy "employees_insert_scoped"
  on public.employees for insert
  with check (public.can_access_org(organization_id));

create policy "employees_update_scoped"
  on public.employees for update
  using (public.can_access_org(organization_id))
  with check (public.can_access_org(organization_id));

-- ---------------------------------------------------------------------------
-- Templates & Template Versions (platform admin writes, org admin reads own)
-- ---------------------------------------------------------------------------
create policy "templates_select_scoped"
  on public.templates for select
  using (public.can_access_org(organization_id));

create policy "templates_write_platform_admin"
  on public.templates for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

create policy "template_versions_select_scoped"
  on public.template_versions for select
  using (public.can_access_org(organization_id));

create policy "template_versions_write_platform_admin"
  on public.template_versions for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

-- ---------------------------------------------------------------------------
-- Invites, Submissions, Review Jobs, Issued Cards (org-scoped)
-- ---------------------------------------------------------------------------
create policy "invites_select_scoped"
  on public.invites for select
  using (public.can_access_org(organization_id));

create policy "invites_write_scoped"
  on public.invites for all
  using (public.can_access_org(organization_id))
  with check (public.can_access_org(organization_id));

create policy "submissions_select_scoped"
  on public.submissions for select
  using (public.can_access_org(organization_id));

create policy "submissions_write_scoped"
  on public.submissions for all
  using (public.can_access_org(organization_id))
  with check (public.can_access_org(organization_id));

create policy "review_jobs_select_scoped"
  on public.review_jobs for select
  using (public.can_access_org(organization_id));

create policy "review_jobs_write_platform_admin"
  on public.review_jobs for all
  using (public.is_platform_admin())
  with check (public.is_platform_admin());

create policy "issued_cards_select_scoped"
  on public.issued_cards for select
  using (public.can_access_org(organization_id));

create policy "issued_cards_write_scoped"
  on public.issued_cards for all
  using (public.can_access_org(organization_id))
  with check (public.can_access_org(organization_id));

-- ---------------------------------------------------------------------------
-- Private Storage Buckets (template-artwork, employee-photos, issued-cards-pdf)
-- Path convention: <organization_id>/...
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('template-artwork', 'template-artwork', false, 10485760, array['image/png', 'image/jpeg']),
  ('employee-photos', 'employee-photos', false, 10485760, array['image/png', 'image/jpeg', 'image/webp']),
  ('issued-cards-pdf', 'issued-cards-pdf', false, 26214400, array['application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "storage_private_select_scoped"
  on storage.objects for select
  using (
    bucket_id in ('template-artwork', 'employee-photos', 'issued-cards-pdf')
    and (
      public.is_platform_admin()
      or public.is_org_admin(public.try_parse_uuid((storage.foldername(name))[1]))
    )
  );

create policy "storage_private_insert_scoped"
  on storage.objects for insert
  with check (
    bucket_id in ('template-artwork', 'employee-photos', 'issued-cards-pdf')
    and (
      public.is_platform_admin()
      or (
        bucket_id in ('employee-photos', 'issued-cards-pdf')
        and public.is_org_admin(public.try_parse_uuid((storage.foldername(name))[1]))
      )
    )
  );

create policy "storage_private_delete_scoped"
  on storage.objects for delete
  using (
    bucket_id in ('template-artwork', 'employee-photos', 'issued-cards-pdf')
    and (
      public.is_platform_admin()
      or (
        bucket_id in ('employee-photos')
        and public.is_org_admin(public.try_parse_uuid((storage.foldername(name))[1]))
      )
    )
  );
