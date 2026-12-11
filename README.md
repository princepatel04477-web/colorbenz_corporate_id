# Colorbenz ID Cards

Multi-company platform for employee ID card collection, automated review, and print preparation.

## Architecture (Phase 1 Foundation)
- **Framework**: Next.js App Router + TypeScript + Tailwind CSS (UI tokens from Stitch project `Colorbenz ID Cards`).
- **Database, Auth & Private Storage**: Self-hosted or local Supabase (Postgres with tenant-scoped Row-Level Security, Supabase Auth, and private Storage buckets `template-artwork`, `employee-photos`, `issued-cards-pdf`).
- **Security**:
  - `SUPABASE_SERVICE_ROLE_KEY` is strictly server-only (`src/lib/env.ts` + `src/lib/supabase/server.ts`).
  - All API routes and Server Components enforce server-side authorization (`requirePlatformAdmin`, `requireOrgAccess`) in addition to Postgres RLS.
  - Private files are served exclusively through `/api/files/[bucket]/[...path]`, which validates organization membership before downloading from private Storage.

## Local Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env.local` and fill in your self-hosted or local Supabase credentials:
   ```bash
   cp .env.example .env.local
   ```
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (keep server-side only)
   - `COLORBENZ_PLATFORM_ADMIN_EMAILS` (comma-separated emails promoted to platform admin on sign-in)

3. **Run Supabase locally (requires Docker)** or apply migrations to your self-hosted Supabase:
   ```bash
   npx supabase start
   npx supabase db reset
   ```
   Migrations are in `supabase/migrations/`:
   - `202612110001_initial_schema.sql`
   - `202612110002_rls_and_storage.sql`

4. **Start the development server**:
   ```bash
   npm run dev
   ```

5. **Run verification checks**:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```
