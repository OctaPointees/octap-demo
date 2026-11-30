# octap-demo: conventions

Read `AGENTS.md` too. This repo is on Next.js 16, so check `node_modules/next/dist/docs/` before relying on memory.

## Workflow

- **One PR per Linear ticket.** Branch names use the Linear slug, e.g. `dinhviethieu2910/oct-384-poc-reset-octap-demo-to-a-nextjs`. PRs are squash-merged.
- **Commits** follow Conventional Commits (`feat(store): …`, `fix(checkout): …`, `chore: …`). PR titles also carry the ticket: `feat(store): … (OCT-384)`.
- **PR body:** `Closes OCT-XXX`, what changed, and how you verified it.
- **Stacked PRs:** base the PR on the upstream branch, not `main`. Update a stack by rebasing, never by merging. After the upstream is squash-merged, run `git rebase --onto origin/main <old-upstream-tip> <branch>` and force-push with `--force-with-lease`.
- **No AI attribution:** no `Co-Authored-By` trailers and no "Generated with" lines, in commits, PRs or code.
- **Before pushing:** `npm run lint && npm run typecheck && npm test && npm run build` must pass. CI runs the same checks.

## Architecture rules

- **Secrets stay on the server.** The OctaP API key, the Supabase service role key and the webhook secret are read only in `src/lib/env.ts`, which imports `server-only`. No `NEXT_PUBLIC_` variable holds a secret.
- **OctaP calls** go through `getOctapClient()` (`src/lib/octap/server.ts`). Every route handler that calls OctaP declares `export const runtime = "nodejs"`.
- **Every OctaP write** goes through `recordOp(kind, idempotencyKey, request, call, { memberId, orderId })` in `src/lib/octap/ops.ts`. Pass the same idempotency key to the SDK inside `call`.
- **Customer identity** is the OctaP `memberId`, which the server takes from `verifyCustomer(idToken)`. Never trust a member ID sent by the browser.
- **Browser calls** to `/api/*` go through `api()` in `src/lib/api.ts`, which adds the bearer token through the registered token getter.
- **Database:** Supabase Postgres only (no Supabase Auth or Realtime). The schema lives in a single migration, `supabase/migrations/0001_init.sql`. Parallel PRs would conflict on that file, so don't change the schema in a feature PR. Send schema changes to the POC coordinator (poc-orcher) first, who lands them once for everyone. After pulling a schema change, run `npx supabase db reset`.
- **Money** is VND in minor units (`*_minor` columns, integers, no decimals). Format it with `formatVnd()`.
- **Missing env must not crash the app.** Show `<ConfigNotice>` in pages and return 503 from routes (catch `NotConfiguredError`).
- **Layout slots:** fill `src/components/layout/header-balance-slot.tsx`, `header-account-slot.tsx` and `inspector-slot.tsx` in their own files. Put client providers in `src/components/providers.tsx`. Don't restructure `src/app/layout.tsx`.
- **Cache Components is off** (`next.config.ts`), because it forbids the `runtime` export. Pages that read live data use `export const dynamic = "force-dynamic"`.

## UI

- Use shadcn/ui primitives (`npx shadcn@latest add <name>`), plus Kokonut UI only where a component is actually used (`npx shadcn@latest add @kokonutui/<name>`). Note that `cn` is imported from the `cn` package.
- System labels, statuses and buttons are in English.
