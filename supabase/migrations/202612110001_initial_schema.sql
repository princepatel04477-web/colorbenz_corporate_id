-- Colorbenz ID Cards — Phase 1 Initial Schema
-- Multi-tenant schema for organizations, memberships, employees, templates,
-- invites, submissions, review jobs, and issued cards.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. Organizations (Company Workspaces)
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  status text not null default 'active' check (status in ('active', 'suspended', 'archived')),
  active_template_version_id uuid null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. User Profiles (linked to auth.users)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  is_platform_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Auto-create profile when a new Supabase auth user is created
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    lower(coalesce(new.email, '')),
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do update
    set email = excluded.email,
        full_name = case
          when excluded.full_name <> '' then excluded.full_name
          else public.profiles.full_name
        end,
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- 3. Organization Memberships & Company Admin Invitations
-- ---------------------------------------------------------------------------
create table public.organization_memberships (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'company_admin' check (role in ('company_admin')),
  status text not null default 'active' check (status in ('active', 'revoked')),
  invited_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, user_id)
);

create index idx_org_memberships_user on public.organization_memberships(user_id);
create index idx_org_memberships_org on public.organization_memberships(organization_id);

create table public.company_admin_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  token_hash text not null unique,
  role text not null default 'company_admin' check (role in ('company_admin')),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid null references public.profiles(id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz null,
  created_at timestamptz not null default now()
);

create index idx_company_admin_invites_org on public.company_admin_invitations(organization_id);
create index idx_company_admin_invites_email on public.company_admin_invitations(lower(email));

-- ---------------------------------------------------------------------------
-- 4. Employees (scoped to organization by organization_id + staff_id)
-- ---------------------------------------------------------------------------
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  staff_id text not null check (char_length(trim(staff_id)) between 1 and 64),
  full_name text not null check (char_length(trim(full_name)) between 1 and 160),
  display_name text null,
  department text not null default '',
  job_title text not null default '',
  email text null,
  status text not null default 'active' check (status in ('active', 'inactive')),
  roster_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, staff_id)
);

create index idx_employees_org_status on public.employees(organization_id, status);
create index idx_employees_org_name on public.employees(organization_id, full_name);

-- ---------------------------------------------------------------------------
-- 5. Templates & Immutable Versions
-- ---------------------------------------------------------------------------
create table public.templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  description text not null default '',
  created_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_templates_org on public.templates(organization_id);

create table public.template_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  template_id uuid not null references public.templates(id) on delete cascade,
  version_number integer not null check (version_number > 0),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  width_mm numeric(6,2) not null default 85.60 check (width_mm > 0),
  height_mm numeric(6,2) not null default 53.98 check (height_mm > 0),
  front_artwork_path text null,
  back_artwork_path text null,
  fields_schema jsonb not null default '[]'::jsonb,
  published_at timestamptz null,
  created_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (template_id, version_number)
);

create index idx_template_versions_org on public.template_versions(organization_id);

alter table public.organizations
  add constraint fk_organizations_active_template_version
  foreign key (active_template_version_id)
  references public.template_versions(id)
  on delete set null;

-- ---------------------------------------------------------------------------
-- 6. Employee Invites (private expiring links, token_hash stored)
-- ---------------------------------------------------------------------------
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  template_version_id uuid null references public.template_versions(id) on delete restrict,
  token_hash text not null unique,
  purpose text not null default 'initial' check (purpose in ('initial', 'resubmission')),
  status text not null default 'active' check (status in ('active', 'used', 'revoked', 'expired')),
  expires_at timestamptz not null,
  used_at timestamptz null,
  created_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index idx_invites_org_employee on public.invites(organization_id, employee_id);
create index idx_invites_status on public.invites(organization_id, status);

-- ---------------------------------------------------------------------------
-- 7. Submissions
-- ---------------------------------------------------------------------------
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  invite_id uuid null references public.invites(id) on delete set null,
  template_version_id uuid null references public.template_versions(id) on delete restrict,
  status text not null default 'submitted' check (
    status in ('draft', 'submitted', 'in_review', 'needs_correction', 'action_required', 'approved', 'rejected')
  ),
  submitted_fields jsonb not null default '{}'::jsonb,
  photo_path text null,
  cropped_photo_path text null,
  correction_reasons jsonb not null default '[]'::jsonb,
  submitted_at timestamptz null,
  reviewed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_submissions_org_employee on public.submissions(organization_id, employee_id);
create index idx_submissions_org_status on public.submissions(organization_id, status);

-- ---------------------------------------------------------------------------
-- 8. Durable Background Review & Render Jobs
-- ---------------------------------------------------------------------------
create table public.review_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  submission_id uuid not null references public.submissions(id) on delete cascade,
  job_type text not null check (job_type in ('review', 'render')),
  idempotency_key text not null unique,
  status text not null default 'queued' check (
    status in ('queued', 'processing', 'succeeded', 'failed', 'retry_scheduled')
  ),
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  last_error text null,
  run_after timestamptz not null default now(),
  locked_at timestamptz null,
  completed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_review_jobs_org_status on public.review_jobs(organization_id, status, run_after);

-- ---------------------------------------------------------------------------
-- 9. Issued Cards (separate issuance records for reprints & replacements)
-- ---------------------------------------------------------------------------
create table public.issued_cards (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  employee_id uuid not null references public.employees(id) on delete cascade,
  submission_id uuid null references public.submissions(id) on delete set null,
  template_version_id uuid null references public.template_versions(id) on delete restrict,
  card_number text not null,
  issuance_type text not null default 'initial' check (issuance_type in ('initial', 'replacement', 'reprint')),
  replacement_reason text null,
  status text not null default 'queued' check (status in ('queued', 'printed', 'issued', 'replaced', 'void')),
  front_pdf_path text null,
  back_pdf_path text null,
  supersedes_card_id uuid null references public.issued_cards(id) on delete set null,
  issued_by uuid null references public.profiles(id) on delete set null,
  issued_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, card_number)
);

create index idx_issued_cards_org_employee on public.issued_cards(organization_id, employee_id);
create index idx_issued_cards_org_status on public.issued_cards(organization_id, status);

-- ---------------------------------------------------------------------------
-- Updated-at trigger helper
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_organizations_updated_at before update on public.organizations for each row execute procedure public.set_updated_at();
create trigger trg_profiles_updated_at before update on public.profiles for each row execute procedure public.set_updated_at();
create trigger trg_memberships_updated_at before update on public.organization_memberships for each row execute procedure public.set_updated_at();
create trigger trg_employees_updated_at before update on public.employees for each row execute procedure public.set_updated_at();
create trigger trg_templates_updated_at before update on public.templates for each row execute procedure public.set_updated_at();
create trigger trg_submissions_updated_at before update on public.submissions for each row execute procedure public.set_updated_at();
create trigger trg_review_jobs_updated_at before update on public.review_jobs for each row execute procedure public.set_updated_at();
create trigger trg_issued_cards_updated_at before update on public.issued_cards for each row execute procedure public.set_updated_at();
