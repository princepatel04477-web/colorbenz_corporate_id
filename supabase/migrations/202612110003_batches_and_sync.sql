-- Colorbenz ID Cards — Phase 4 & 5 Print Batches & Roster Synchronization

create table public.print_batches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  batch_code text not null,
  status text not null default 'queued' check (status in ('draft', 'queued', 'printed')),
  layout_config jsonb not null default '{}'::jsonb,
  sheet_pdf_path text null,
  created_by uuid null references public.profiles(id) on delete set null,
  printed_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, batch_code)
);

create index idx_print_batches_org on public.print_batches(organization_id, created_at desc);

create table public.print_batch_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  batch_id uuid not null references public.print_batches(id) on delete cascade,
  issued_card_id uuid not null references public.issued_cards(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'printed')),
  created_at timestamptz not null default now(),
  unique (batch_id, issued_card_id)
);

create index idx_print_batch_items_batch on public.print_batch_items(batch_id);
create index idx_print_batch_items_card on public.print_batch_items(issued_card_id);

create table public.roster_sync_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  source text not null default 'csv' check (source in ('csv', 'hr_connector')),
  status text not null default 'applied' check (status in ('preview', 'applied')),
  file_hash text null,
  summary jsonb not null default '{}'::jsonb,
  applied_actions jsonb not null default '[]'::jsonb,
  created_by uuid null references public.profiles(id) on delete set null,
  applied_at timestamptz null,
  created_at timestamptz not null default now()
);

create index idx_roster_sync_runs_org on public.roster_sync_runs(organization_id, created_at desc);

alter table public.print_batches enable row level security;
alter table public.print_batch_items enable row level security;
alter table public.roster_sync_runs enable row level security;

create policy "print_batches_scoped"
  on public.print_batches for all
  using (public.can_access_org(organization_id))
  with check (public.can_access_org(organization_id));

create policy "print_batch_items_scoped"
  on public.print_batch_items for all
  using (public.can_access_org(organization_id))
  with check (public.can_access_org(organization_id));

create policy "roster_sync_runs_scoped"
  on public.roster_sync_runs for all
  using (public.can_access_org(organization_id))
  with check (public.can_access_org(organization_id));

create trigger trg_print_batches_updated_at
  before update on public.print_batches
  for each row execute procedure public.set_updated_at();
