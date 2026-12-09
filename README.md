# octap-demo: Thread & Co.

A fictional clothing store that integrates OctaP loyalty through the public API and SDKs only. It is the merchant-side POC for the Review 2 workflows: earn and redeem at checkout (WF-02) and the customer side of vouchers (WF-03).

- **App:** Next.js (App Router, TypeScript), Tailwind v4, shadcn/ui and Kokonut UI.
- **Database:** Supabase Postgres, used only as a database (no Supabase Auth or Realtime).
- **OctaP:** `@octap/sdk` on the server holds the API key. `@octap/browser-sdk` in the browser signs the customer in on OctaP's own page, in a popup. The OctaP `memberId` is the customer's identity, so the store has no user table.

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
- Set the `OCTAP_*` and `NEXT_PUBLIC_OCTAP_*` values for your OctaP organization (org ID, API key, webhook secret; plus the API URL unless you use the default `https://api.octap.biz`). Add `http://localhost:3000` to the organization's sign-in origins, or Core refuses the sign-in popup with 403.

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

- `products`: the catalogue, with a `slug` for its page and a `category` (tops, bottoms, outerwear, accessories).
- `product_variants`: what is actually sold, one row per size and colour, with its `stock`. Products and variants are the only tables with a public (anon) read policy.
- `orders`, `order_items`: money in VND minor units (`*_minor`, đồng). Each order belongs to an OctaP `member_id`, keeps the chosen variants, the recipient, the shipping fee (`shipping_minor`) and any voucher (`voucher_*`). `total_paid_minor` is the goods after discounts (what points are earned on); `charge_minor` adds shipping (what the customer pays).
- `octap_ops`: one row per OctaP write, with the request, response, error, and the match keys (`transaction_id`, `voucher_ownership_id`, `status`) that webhooks use to find their op.
- `octap_webhook_events`: verified webhook events, holding the event data only (no headers, no signature).
- `customer_emails`: emails the store sent a customer because of a webhook (today: level-up), one per event, with what was sent and whether it went out.

Schema changes go through the POC coordinator first, so parallel PRs don't conflict on the migrations. OCT-399 adds `0002_storefront.sql` and `0003_stock_holds.sql`. After pulling one, run `npx supabase db reset`.

RLS is on for every table. The server writes with the service role.

## Checkout and earn

1. The cart lives in the browser, one line per variant. `POST /api/orders` sends variant ids, quantities and the recipient (name, Vietnamese phone, address) only; the server prices the order from `products`, checks the stock and adds the flat shipping fee (30.000 ₫).
2. Pay first **holds the stock** (`hold_order_stock`): in one transaction it takes every line's stock, before a voucher is used or money is asked for. Two customers paying for the last unit queue on the variant's row, so only one gets it; the other gets 409 `out_of_stock` naming the item, and any points they spent on the order are given back (`refund-redeem-<orderId>`). Then `POST /api/orders/:id/pay` calls `start_payment`, which keeps that hold and moves the order `pending → awaiting_payment`, and starts the payment provider (`PAYMENT_PROVIDER`, default `mock`, which pays at once) for `charge_minor`. A failed payment or a refund gives the stock back once (`release_order_stock`).
3. A hold nobody pays is released (`release_stale_holds`, run before stock is read or taken): a pending order after 15 minutes (Pay started, the voucher step never finished), and an order left at the payment provider after 30 minutes, which becomes `payment_failed`. A pending order whose voucher is already used keeps its hold.
4. Once the provider confirms the payment, `markPaidAndEarn` moves the order `awaiting_payment → paid` (again one conditional update) and calls `earnPoints` on `total_paid_minor` with the key `earn-<orderId>`. A double click or a retry returns the same earn.
5. `GET /api/orders/:id` brings the earn up to date: a pending earn is matched in the member's transactions until it is confirmed. A call whose outcome is unknown is looked up by its key, then retried with the same key.
6. After a failed earn (422 budget, 402 license, or a chain failure), `POST /api/orders/:id/earn` tries again with a new key (`earn-<orderId>-2`, `-3`, ...). The order stays paid either way.

### Redeem points at checkout

Before paying, the customer can use points on a pending order. One point is worth `POINT_VALUE_MINOR` (a store setting; OctaP doesn't set it).

1. `POST /api/orders/:id/redeem/reserve` with `{ points }`. The server works out the discount and calls `reservePosRedemption` under `redeem-<orderId>-<n>`. It keeps `n` while the hold is open and the amount is unchanged. It moves to the next `n` when Core released or refused the last hold, or when the amount changed and no finalize is in flight.
2. The customer approves on their own device: `auth.signTransaction(transactionBytes)` from `@octap/browser-sdk`. The store's API key alone can never spend points. Cancelling spends nothing; Core frees an unsigned hold within 30 minutes.
3. `POST /api/orders/:id/redeem/finalize` with `{ digest, signature }`. Only on success does one guarded update set `points_redeemed`, `discount_minor` and `total_paid_minor`.
4. A finalize with no answer is "checking": the server reads Core's transaction until it settles. Payment and any new amount wait until then, so the total can't change after paying.
5. A refund reverses the earn first (`refund-<orderId>`), then gives the spent points back (`refund-redeem-<orderId>`). If the earn can't be reversed, the refund stops before the second step.

### Use a voucher at checkout

A voucher the customer holds can take money off a pending order: amount off (at most the goods) or percent off (rounded down, capped by the voucher's `maxDiscountVnd`), when the goods reach its `minOrderVnd`. One voucher per order, applied before points, never to the shipping fee. Other voucher kinds (free item, free shipping…) aren't applied by this store.

1. `POST /api/orders/:id/voucher` with `{ serialCode }` **selects** it: the order is discounted at once (`voucher_state = 'selected'`), nothing is signed, and `DELETE` takes it off again. Points then cover only what is left.
2. **Pay** uses it first. `POST /api/orders/:id/voucher/prepare` holds the order's stock, then calls `prepareVoucherUse` (key `use-<serialCode>-<n>`, recorded against the order), the customer's device signs it with `auth.signAndFinalizeVoucherUse`, and `POST /api/orders/:id/voucher/confirm` marks it `used` once OctaP reports it REDEEMED. Only then does `pay` run; it refuses an order whose voucher is still only selected.
3. Core's use request carries no order, so the store binds the voucher itself: it confirms a voucher only for the order its use was prepared for, and a unique index lets a voucher be used on one order at most.

### VNPay sandbox (`PAYMENT_PROVIDER=vnpay`)

1. `pay` sends the browser to VNPay with a signed URL: HMAC-SHA512 over the sorted, form-encoded `vnp_*` query, `vnp_Amount = total_paid_minor × 100`, `vnp_TxnRef` = the order id without hyphens.
2. VNPay brings the customer back to `/payments/vnpay/return`. That page only shows the result: anyone can open the URL, so it never pays or earns.
3. VNPay's IPN (`GET /api/payments/vnpay/ipn`, server to server) is what settles the order. It checks the signature (97), the order and merchant code (01) and the amount (04). Paid → `markPaidAndEarn`; cancelled or failed → `payment_failed`, no earn. A repeat for a settled order answers 02 and earns nothing new.
4. An order with nothing to pay (`total_paid_minor = 0`, e.g. points cover it all) never goes to VNPay: `pay` marks it paid directly, with `payment_provider = 'none'`.

In the VNPay merchant portal, set the IPN URL to `<public origin>/api/payments/vnpay/ipn`. Locally that needs a tunnel; on Cloudflare Workers the URL is already public.

### Level-up email

When a customer moves up a membership level, OctaP sends `membership.level.changed` with `direction: "UP"`. The webhook route then:

1. claims the event in `customer_emails` (unique `event_id`), so a retried or replayed delivery never sends twice;
2. reads the customer's name and email from OctaP with the API key (`GET /v1/members/:id`, `getMemberProfile` in `@octap/sdk`). OctaP's customer token carries no email, so the store asks OctaP for it;
3. sends "You're now Gold at Thread & Co." from the store's Gmail account over SMTP (`smtp.gmail.com:465`, signed in with an app password), or, without `GMAIL_USER`/`GMAIL_APP_PASSWORD`, only logs it.

The outcome (`sent`, `logged`, `skipped` when there is no email, `failed`) is recorded and listed in the Inspector under "Emails from the store". An email failure never fails the webhook. Moves down and removed levels send nothing.

## Demo

The 10-minute demo script (WF-02 and the customer side of WF-03, with what the SDK Inspector shows at each step) is in [`docs/demo-script.md`](docs/demo-script.md).

## Production notes

This is a POC. A real store would close these gaps first:

- **No user table linked to OctaP members.** The store has no `users` table. The OctaP `memberId` that `verifyCustomer` returns is the customer's only identity.
  - A real store keeps its own `user_id ↔ member_id` table, because OctaP has no field for a merchant's user ID.
  - It would use that table for addresses, support and order history that outlives a loyalty account.
- **The session is kept in `sessionStorage`.**
  - `@octap/browser-sdk` (0.4) keeps the customer's signing key in a hidden frame on OctaP's own origin, never in this page, and that frame signs only what Core prepared for this organization. The store sends no Content Security Policy; if you add one, allow the OctaP API origin in `frame-src`.
  - `@octap/browser-sdk` runs with `persistence: 'session'`, so closing the tab signs the customer out. Every server call re-checks the customer token (bound to this organization, valid up to an hour) with `verifyCustomer`.
  - A real store would usually keep its own server session, issued once the token is verified, rather than send the OctaP token on every request.
- **Payment runs in the VNPay sandbox only.**
  - No real money moves. The mock provider (`PAYMENT_PROVIDER=mock`) is kept as a fallback.
  - A refund reverses the order's points in OctaP. It does not refund the money through VNPay.
- **Secrets stay on the server.** `SUPABASE_SERVICE_ROLE_KEY`, `OCTAP_API_KEY`, `OCTAP_WEBHOOK_SECRET`, `GMAIL_APP_PASSWORD` and the VNPay hash secret are read only in `src/lib/env.ts`. No `NEXT_PUBLIC_` variable holds a secret.
- **A voucher is spent when Pay starts.** It is used on Sui before the customer reaches VNPay. If they then abandon the payment, the voucher stays on that order (paying it later still gets the discount) but can't move to another one. A voucher on a refunded order stays used.
- **Shipping is one flat fee** with no address check, carrier or delivery tracking.
- **Stock is held from Pay, not from the cart.** A cart or an unpaid order reserves nothing. Holds nobody pays are released only when the store next reads or takes stock (no background job), after 15 minutes, or 30 minutes at VNPay. A VNPay payment confirmed after those 30 minutes finds its order `payment_failed`: the store keeps VNPay's reference on the order and logs an error, and the money is refunded by hand in the merchant portal (VNPay's own window is 15 minutes, so this should be rare).
- **The customer refunds their own order.** The refund route only checks that the customer is signed in. In a real store, staff refund after the goods come back; the customer only asks for a return. The store has no staff side.
- **Buying needs an OctaP sign-in.** A real store lets guests buy, and signing in only earns points.
- **An unpaid order can't be cancelled.** A `pending` order stays open; points held for it return on their own within 30 minutes.
- **No receipts.** Orders are listed under **Orders**, but no confirmation email or invoice is sent.
- **Points and the earn rate are set together.** OctaP's earn rate decides how many points an order earns; `POINT_VALUE_MINOR` decides what a point is worth here. At the default of 1 đồng a point, an earn rate of 5% gives back 5%. Price vouchers in the same unit: a 20,000 ₫ voucher costs 20,000 points.
- **The Inspector is a demo tool.** It shows the signed-in customer's own OctaP calls, redacted. A real store would not show its API log to customers. It is hidden by default: open any page with `?inspector=1` (kept for the browser session, `?inspector=0` turns it off) or set `NEXT_PUBLIC_SHOW_INSPECTOR=true`.

## Deploy (Cloudflare Workers)

The store runs on Cloudflare Workers through [OpenNext](https://opennext.js.org/cloudflare) (`@opennextjs/cloudflare`), at `https://octap-demo.octapointees.workers.dev`. `wrangler.jsonc` names the worker and turns on `nodejs_compat`, which the OctaP routes (`runtime = "nodejs"`) need.

- **Run the Workers build locally:** `npm run cf:preview`. It builds with OpenNext and serves the worker with `wrangler dev` on port 8787 (add `-- --port 3002` to `wrangler dev` to keep the sign-in origin). The local `.env.local` is used.
- **Deploy through Workers Builds**, Cloudflare's build from GitHub: in the Cloudflare dashboard, connect the worker to this repository with the build command `npx opennextjs-cloudflare build` and the deploy command `npx opennextjs-cloudflare deploy`. Pushes to `main` deploy production, other branches get a preview URL.
- **The OctaP packages must be installed.** `npm run dev` and `npm run build` (so Workers Builds too) first check that `@octap/sdk`, `@octap/browser-sdk` and `@octap/contracts` are in `node_modules`. If any is missing, they stop with one line naming it and the `npm install` command.
- **Don't deploy from a machine with `.env` files.** The OpenNext build bundles every `.env*` file it finds into the worker, so a local deploy would ship local secrets. `npm run cf:deploy` refuses while any is present.
- **Variables:** every variable is read at run time, so set each as a worker variable or secret (dashboard → Settings → Variables and Secrets, or `npx wrangler secret put <NAME>`). A change applies without a rebuild. `NEXT_PUBLIC_OCTAP_ORG_ID` and `NEXT_PUBLIC_OCTAP_API_URL` keep their names, but the root layout reads them per request and passes them to the browser; only `NEXT_PUBLIC_SHOW_INSPECTOR` is still read at build time.

The OctaP and VNPay side of this list is OCT-392, which the Owner and System Admin do on testnet. In the table, `<store-url>` is the worker's URL.

| Variable | Where it comes from |
| --- | --- |
| `NEXT_PUBLIC_OCTAP_API_URL` | OctaP Core testnet API URL, read by the browser and the server. Leave empty only for `https://api.octap.biz`. |
| `NEXT_PUBLIC_OCTAP_RECEIPT_URL` | OctaP's receipt site, opened by **View receipt** on My vouchers. Leave empty for `https://me.octap.biz`. |
| `NEXT_PUBLIC_OCTAP_ORG_ID` | the demo organization's ID |
| `NEXT_PUBLIC_SHOW_INSPECTOR` | optional: `true` shows the SDK Inspector to everyone. Otherwise it shows only after `?inspector=1` |
| `OCTAP_API_KEY` | an API key with `read` and `write` scopes, created by the Owner in the console |
| `OCTAP_WEBHOOK_SECRET` | shown once when the Owner registers `https://<store-url>/api/octap/webhook` in the console |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | the hosted Supabase project, with every migration in `supabase/migrations/` and `seed.sql` applied |
| `POINT_VALUE_MINOR` | store value of one point in đồng (default 1). Set it with the program's earn rate: 1 đồng a point and an earn rate of 5% give back 5% of what the customer paid |
| `PAYMENT_PROVIDER` | `vnpay` for the demo, `mock` as the fallback |
| `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` | the VNPay sandbox merchant. Set its IPN URL to `https://<store-url>/api/payments/vnpay/ipn` in the merchant portal. |
| `VNPAY_URL` | the sandbox payment URL (`https://sandbox.vnpayment.vn/paymentv2/vpcpay.html`) |
| `VNPAY_RETURN_URL` | `https://<store-url>/payments/vnpay/return` |
| `OCTAP_CAMPAIGN_ID` | optional: a live campaign that boosts earns |
| `GMAIL_USER`, `GMAIL_APP_PASSWORD` | optional: the Gmail address level-up emails come from, and an [app password](https://myaccount.google.com/apppasswords) for it (needs 2-Step Verification on that account). Without them the store only logs each email and shows it in the Inspector. Gmail allows about 500 emails a day. |
| `EMAIL_FROM` | optional: the From header, e.g. `"Thread & Co." <shop@gmail.com>` (default: `"Thread & Co." <GMAIL_USER>`). Gmail sends only as its own address. |
| `STORE_URL` | optional: `https://<store-url>`, for the link in emails |

On testnet, the organization also needs everything else in OCT-392's checklist:
- `https://<store-url>` in its sign-in origins (`PUT /v1/console/organizations/:id/sign-in-origins` as Owner or BD, until the console screen exists). Without it, Core refuses the sign-in popup with 403;
- Core's `CUSTOMER_TOKEN_SIGNING_KEY` set, or customer sign-in and `verifyCustomer` answer 503;
- a license covering earns, POS reserves and paid claims (otherwise 402);
- a provisioned program;
- an earn rate and issuance budget;
- one ACTIVE paid voucher with `perMemberLimit` 1–2;
- a demo Google account with one confirmed earn made at least an hour before the demo.

## TODO (OCT-393)

- [ ] Deploy to Cloudflare Workers with every variable above set.
- [ ] Two full dry runs of `docs/demo-script.md` on the deployed URL, with no manual fixes.
- [ ] Record the backup video of a full run.
