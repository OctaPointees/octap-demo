-- octap-demo: the whole POC schema in one migration.
-- The store keeps no user table: the OctaP memberId (organizationEndUserId) is the
-- customer's identity. Money is VND in minor units (đồng, no decimals).
-- Every write goes through the Next.js server with the service role. RLS is on for
-- every table; the only non-service policy is public read on products.

-- ---------------------------------------------------------------------------
-- products
-- ---------------------------------------------------------------------------
create table public.products (
  id          text primary key,
  name        text   not null,
  description text   not null default '',
  price_minor bigint not null check (price_minor >= 0),
  image_url   text   not null
);

-- ---------------------------------------------------------------------------
-- orders + order_items
-- ---------------------------------------------------------------------------
create table public.orders (
  id               uuid primary key default gen_random_uuid(),
  member_id        text   not null,
  status           text   not null default 'pending'
    check (status in ('pending', 'awaiting_payment', 'paid', 'payment_failed', 'refunded')),
  subtotal_minor   bigint not null default 0 check (subtotal_minor >= 0),
  points_redeemed  bigint not null default 0 check (points_redeemed >= 0),
  discount_minor   bigint not null default 0 check (discount_minor >= 0),
  total_paid_minor bigint not null default 0 check (total_paid_minor >= 0),
  payment_provider text,
  payment_ref      text,
  created_at       timestamptz not null default now()
);

create index orders_member_id_created_at_idx on public.orders (member_id, created_at desc);
create unique index orders_payment_ref_idx on public.orders (payment_provider, payment_ref)
  where payment_ref is not null;

create table public.order_items (
  order_id   uuid   not null references public.orders (id) on delete cascade,
  product_id text   not null references public.products (id),
  qty        int    not null check (qty > 0),
  unit_minor bigint not null check (unit_minor >= 0),
  primary key (order_id, product_id)
);

create index order_items_product_id_idx on public.order_items (product_id);

-- ---------------------------------------------------------------------------
-- octap_ops: one row per OctaP write call, written by recordOp()
-- ---------------------------------------------------------------------------
create table public.octap_ops (
  id                   uuid primary key default gen_random_uuid(),
  order_id             uuid references public.orders (id) on delete set null,
  member_id            text not null,
  kind                 text not null
    check (kind in ('earn', 'redeem_reserve', 'redeem_finalize', 'reverse', 'voucher_claim', 'voucher_use', 'verify_customer')),
  idempotency_key      text not null unique,
  -- match keys copied from the SDK response, so webhooks can find their op
  transaction_id       text,
  voucher_ownership_id text,
  status               text
    check (status in (
      'PENDING', 'CONFIRMED', 'FAILED', 'REVERSED',           -- loyalty transactions
      'RESERVED', 'AVAILABLE', 'REDEEMED', 'EXPIRED', 'CANCELLED' -- voucher ownerships
    )),
  request              jsonb not null,
  response             jsonb,
  error                jsonb,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index octap_ops_order_id_idx on public.octap_ops (order_id);
create index octap_ops_member_id_created_at_idx on public.octap_ops (member_id, created_at desc);
create index octap_ops_transaction_id_idx on public.octap_ops (transaction_id);
create index octap_ops_voucher_ownership_id_idx on public.octap_ops (voucher_ownership_id);
create index octap_ops_created_at_idx on public.octap_ops (created_at desc);

create function public.set_updated_at() returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger octap_ops_set_updated_at
  before update on public.octap_ops
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- octap_webhook_events: verified webhook deliveries (event data only)
-- ---------------------------------------------------------------------------
create table public.octap_webhook_events (
  event_id    text primary key,
  type        text  not null,
  data        jsonb not null,
  member_id   text,
  op_id       uuid references public.octap_ops (id) on delete set null,
  received_at timestamptz not null default now()
);

create index octap_webhook_events_member_id_idx on public.octap_webhook_events (member_id);
create index octap_webhook_events_op_id_idx on public.octap_webhook_events (op_id);
create index octap_webhook_events_received_at_idx on public.octap_webhook_events (received_at desc);

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.products             enable row level security;
alter table public.orders               enable row level security;
alter table public.order_items          enable row level security;
alter table public.octap_ops            enable row level security;
alter table public.octap_webhook_events enable row level security;

create policy "products are public" on public.products
  for select to anon, authenticated
  using (true);
