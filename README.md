# Colorbenz ID Cards

Multi-company platform for employee ID card collection, automated review, and print preparation.

## Architecture

- **App**: Next.js (App Router) + TypeScript + Tailwind, deployed to **Cloudflare Workers** with OpenNext.
- **Data, auth, files**: Colorbenz **self-hosted Supabase** (Postgres + RLS, Auth, private Storage buckets `template-artwork`, `employee-photos`, `issued-cards-pdf`).
- **Server-only Supabase access**: the browser never calls Supabase. Sign-in, sign-out, uploads and downloads all go through the app's server routes, so only the Worker needs to reach Supabase. All Supabase settings are read at runtime (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`), so changing them needs no rebuild.
- **Accounts**: public sign-up stays **disabled** on Supabase. Accounts are created server-side with the service-role admin API:
  - **Colorbenz staff** (platform admins): *Colorbenz Staff* page, or, for the very first admin, *First-time setup* on the login page. Setup needs an email in `COLORBENZ_PLATFORM_ADMIN_EMAILS` and the secret `ADMIN_SETUP_CODE`, and is off while that code is unset.
  - **Company team** (company admins): each company's *Team* page. Add someone directly with a password, or send an invitation link where they choose their own password.
  - **Employees** need no account. They use private, expiring form links.
- **Background jobs**: review and render jobs are stored in Postgres. They run right after a submission and again every 5 minutes from a Cloudflare Cron Trigger (`custom-worker.ts`, which calls `POST /api/jobs/process` with `WORKER_CRON_SECRET`).

## Local development

1. `npm install`
2. `cp .env.example .env.local` and fill in:
   - `SUPABASE_URL`: the dedicated "Corporate-ID-Card" instance on `barboox` over Tailscale, `http://100.120.239.58:8400` (Studio is at `:3400`)
   - `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`) and `SUPABASE_SERVICE_ROLE_KEY`
   - `COLORBENZ_PLATFORM_ADMIN_EMAILS`, and `ADMIN_SETUP_CODE` (16+ random characters) if you still need to create the first admin
3. Apply any new migrations in `supabase/migrations/` (in filename order) from the Studio SQL editor. On the barboox instance, everything up to `202612120001_team_members.sql` is applied as of 2026-12-12; `202612120002_lock_admin_flag.sql` still has to be run.
4. `npm run dev`, open `/login`, then sign in. For the first admin, use **First-time setup** with that email and code.
5. Check `GET /api/health`. It reports whether the server can reach Supabase.

## Deploy to Cloudflare

Same setup as School Store: Supabase stays on barboox, and the Cloudflare Worker reaches it through a Cloudflare tunnel that barboox runs itself.

```
browser -> Worker (colorbenz-id-cards.colorbenz.workers.dev) -> *.trycloudflare.com tunnel -> barboox :8400 (Supabase API)
```

- The tunnel's address changes whenever it restarts. barboox reports the new address to the Worker (`POST /api/origin` with `REGISTER_SECRET`), which keeps it in Worker KV (`sb_origin`). The app always reads it from there (`src/lib/supabase/origin.ts`), so a restart never breaks the app or signs anyone out.
- Only the Supabase API paths go through the tunnel (`deploy/barboox/gate.conf`). Studio stays on the tailnet.
- barboox setup (one time): [`deploy/barboox/README.md`](deploy/barboox/README.md).

Worker secrets (one time):

```bash
npm run secrets:cf    # sends both Supabase keys, and creates REGISTER_SECRET and WORKER_CRON_SECRET in .env.local
npx wrangler secret put COLORBENZ_PLATFORM_ADMIN_EMAILS
npx wrangler secret put ADMIN_SETUP_CODE   # only to create the first admin; delete it afterwards
# optional: EMAIL_API_KEY, PHOTO_AI_API_KEY
npm run deploy:cf
```

`deploy:cf` rebuilds first and removes `.env*` values from the build (`scripts/strip-bundled-env.mjs`), because OpenNext would otherwise put local secrets inside the Worker's code.

Non-secret settings (`APP_URL`, `EMAIL_PROVIDER`, `PHOTO_AI_PROVIDER`) live in `vars` in `wrangler.jsonc`. After deploying, open `https://<app>/api/health` and confirm `"reachable": true`.

## Checks

```bash
npm run typecheck
npm test
npm run build
npm run build:cf
```
