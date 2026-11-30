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
| `npm test` | Vitest: VNPay signing vectors, plus IPN scenarios against the local Supabase (skipped without `SUPABASE_*`) |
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
src/lib/orders/service.ts           orders: create, pay, markPaidAndEarn, earn status (server-only)
src/lib/payments/                   payment adapter (PaymentProvider) and the mock provider
src/components/layout/*-slot.tsx    layout slots: header balance, header account, Inspector
```

## Data model

- `products`: the catalogue. The only table with a public (anon) read policy.
- `orders`, `order_items`: money in VND minor units (`*_minor`, đồng). Each order belongs to an OctaP `member_id`.
- `octap_ops`: one row per OctaP write, with the request, response, error, and the match keys (`transaction_id`, `voucher_ownership_id`, `status`) that webhooks use to find their op.
- `octap_webhook_events`: verified webhook events, holding the event data only (no headers, no signature).

Schema changes go through the POC coordinator first, so parallel PRs don't conflict on `0001_init.sql`. After pulling one, run `npx supabase db reset`.

RLS is on for every table. The server writes with the service role.

## Checkout and earn

1. The cart lives in the browser. `POST /api/orders` sends product ids and quantities only; the server prices the order from `products`.
2. `POST /api/orders/:id/pay` moves the order `pending → awaiting_payment` in one conditional update, then starts the payment provider (`PAYMENT_PROVIDER`, default `mock`, which pays at once).
3. Once the provider confirms the payment, `markPaidAndEarn` moves the order `awaiting_payment → paid` (again one conditional update) and calls `earnPoints` on `total_paid_minor` with the key `earn-<orderId>`. A double click or a retry returns the same earn.
4. `GET /api/orders/:id` brings the earn up to date: a pending earn is matched in the member's transactions until it is confirmed. A call whose outcome is unknown is looked up by its key, then retried with the same key.
5. After a failed earn (422 budget, 402 license, or a chain failure), `POST /api/orders/:id/earn` tries again with a new key (`earn-<orderId>-2`, `-3`, ...). The order stays paid either way.

### Redeem points at checkout

Before paying, the customer can use points on a pending order. One point is worth `POINT_VALUE_MINOR` (a store setting; OctaP doesn't set it).

1. `POST /api/orders/:id/redeem/reserve` with `{ points }`. The server works out the discount and calls `reservePosRedemption` under `redeem-<orderId>-<n>`. It keeps `n` while the hold is open and the amount is unchanged. It moves to the next `n` when Core released or refused the last hold, or when the amount changed and no finalize is in flight.
2. The customer approves on their own device: `auth.signTransaction(transactionBytes)` from `@octap/browser-sdk`. The store's API key alone can never spend points. Cancelling spends nothing; Core frees an unsigned hold within 30 minutes.
3. `POST /api/orders/:id/redeem/finalize` with `{ digest, signature }`. Only on success does one guarded update set `points_redeemed`, `discount_minor` and `total_paid_minor`.
4. A finalize with no answer is "checking": the server reads Core's transaction until it settles. Payment and any new amount wait until then, so the total can't change after paying.
5. A refund reverses the earn first (`refund-<orderId>`), then gives the spent points back (`refund-redeem-<orderId>`). If the earn can't be reversed, the refund stops before the second step.

### VNPay sandbox (`PAYMENT_PROVIDER=vnpay`)

1. `pay` sends the browser to VNPay with a signed URL: HMAC-SHA512 over the sorted, form-encoded `vnp_*` query, `vnp_Amount = total_paid_minor × 100`, `vnp_TxnRef` = the order id without hyphens.
2. VNPay brings the customer back to `/payments/vnpay/return`. That page only shows the result: anyone can open the URL, so it never pays or earns.
3. VNPay's IPN (`GET /api/payments/vnpay/ipn`, server to server) is what settles the order. It checks the signature (97), the order and merchant code (01) and the amount (04). Paid → `markPaidAndEarn`; cancelled or failed → `payment_failed`, no earn. A repeat for a settled order answers 02 and earns nothing new.
4. An order with nothing to pay (`total_paid_minor = 0`, e.g. points cover it all) never goes to VNPay: `pay` marks it paid directly, with `payment_provider = 'none'`.

In the VNPay merchant portal, set the IPN URL to `<public origin>/api/payments/vnpay/ipn`. Locally that needs a tunnel; on Vercel the URL is already public.

## Production notes

- **User mapping:** a real store keeps its own `user_id ↔ member_id` table. OctaP has no field for a merchant's user ID. This POC skips the mapping.
- **Secrets:** `SUPABASE_SERVICE_ROLE_KEY`, `OCTAP_API_KEY`, `OCTAP_WEBHOOK_SECRET` and `VNPAY_HASH_SECRET` are server-only. No `NEXT_PUBLIC_` variable holds a secret.
