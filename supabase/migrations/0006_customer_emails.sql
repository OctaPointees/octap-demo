-- ---------------------------------------------------------------------------
-- customer_emails: emails the store sends its customers
-- ---------------------------------------------------------------------------
-- The first kind is the level-up email: OctaP's `membership.level.changed` webhook says a customer
-- moved up, the store reads their email with `getMemberProfile` and congratulates them. One row per
-- webhook event, so a retried or replayed delivery never sends twice.
--
-- `status`: `sending` while the store sends it; `sent` by the email provider (`provider_id`);
-- `logged` when no provider is set up, so the demo shows what would have gone out; `skipped` when
-- the customer has no email (`error` says why); `failed` when the provider or OctaP refused.

create table public.customer_emails (
  id          uuid primary key default gen_random_uuid(),
  event_id    text not null unique references public.octap_webhook_events (event_id) on delete cascade,
  kind        text not null check (kind in ('level_up')),
  member_id   text not null,
  to_email    text,
  subject     text not null,
  body_text   text not null,
  status      text not null default 'sending'
    check (status in ('sending', 'sent', 'logged', 'skipped', 'failed')),
  provider_id text,
  error       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index customer_emails_member_id_created_at_idx on public.customer_emails (member_id, created_at desc);

-- the service role only, like the other OctaP tables
alter table public.customer_emails enable row level security;
