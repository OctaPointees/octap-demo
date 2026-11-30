# octap-demo: Thread & Co.

A fictional clothing store that integrates OctaP loyalty through the public API and SDKs only. It is the merchant-side POC for the Review 2 workflows: earn and redeem at checkout (WF-02) and the customer side of vouchers (WF-03).

- **App:** Next.js (App Router, TypeScript), Tailwind v4, shadcn/ui and Kokonut UI.
- **Database:** Supabase Postgres, used only as a database (no Supabase Auth or Realtime).
- **OctaP:** `@octap/sdk` on the server holds the API key. `@octap/browser-sdk` in the browser handles Google sign-in. The OctaP `memberId` is the customer's identity, so the store has no user table.

## Run locally

Prerequisites: Node 24+, and Docker or Podman for the local Supabase stack.

```bash
npm install
npx supabase start            # first run pulls images; applies migrations + seed
npx supabase status -o env    # shows API_URL and SERVICE_ROLE_KEY
cp .env.example .env.local    # then fill it in (see below)
npm run dev                   # http://localhost:3000
```

In `.env.local`:

- Set `SUPABASE_URL` to `API_URL` (default `http://127.0.0.1:54321`), and `SUPABASE_SERVICE_ROLE_KEY` to `SERVICE_ROLE_KEY`.
- Set the `OCTAP_*` and `NEXT_PUBLIC_OCTAP_*` values for your OctaP organization (API URL, org ID, Google client ID, API key, webhook secret).

The home page lists the 8 seeded products from Supabase. Any variable that is missing shows up in a "Configure .env" notice. The app does not crash.

**Podman on Windows:** if the Supabase CLI can't find Docker, point it at Podman's Docker-compatible pipe:

```bash
DOCKER_HOST=npipe:////./pipe/docker_engine npx supabase start
```

**Reset the database** (re-applies the migration and the seed): `npx supabase db reset`.

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run lint` | ESLint |
| `npm run typecheck` | Generate route types, then `tsc --noEmit` |
| `npm run build` | Production build |
| `npm run db:start` / `db:reset` / `db:stop` | Local Supabase stack |

CI (`.github/workflows/check.yml`) runs lint, typecheck and build on every PR and on every push to `main`. It builds with dummy env values.

## Layout

```
supabase/migrations/0001_init.sql   the whole schema (one migration)
supabase/seed.sql                   8 products, VND
src/lib/env.ts                      server env (server-only), env.public.ts for NEXT_PUBLIC_
src/lib/supabase/server.ts          service-role client (server-only)
src/lib/octap/server.ts             the one OctaPointClient (server-only)
src/lib/octap/ops.ts                recordOp(): runs an OctaP write and logs it to octap_ops
src/lib/api.ts                      browser fetch wrapper with a pluggable token getter
src/components/layout/*-slot.tsx    layout slots: header balance, header account, Inspector
```

## Data model

- `products`: the catalogue. The only table with a public (anon) read policy.
- `orders`, `order_items`: money in VND minor units (`*_minor`, đồng). Each order belongs to an OctaP `member_id`.
- `octap_ops`: one row per OctaP write, with the request, response, error, and the match keys (`transaction_id`, `voucher_ownership_id`, `status`) that webhooks use to find their op.
- `octap_webhook_events`: verified webhook events, holding the event data only (no headers, no signature).

Schema changes go through the POC coordinator first, so parallel PRs don't conflict on `0001_init.sql`. After pulling one, run `npx supabase db reset`.

RLS is on for every table. The server writes with the service role.

## Production notes

- **User mapping:** a real store keeps its own `user_id ↔ member_id` table. OctaP has no field for a merchant's user ID. This POC skips the mapping.
- **Secrets:** `SUPABASE_SERVICE_ROLE_KEY`, `OCTAP_API_KEY` and `OCTAP_WEBHOOK_SECRET` are server-only. No `NEXT_PUBLIC_` variable holds a secret.
