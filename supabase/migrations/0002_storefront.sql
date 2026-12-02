-- OCT-399: a storefront like a real clothing shop.
-- Products get a slug and a category, and are sold as size/colour variants with stock.
-- Orders keep the chosen variant, the recipient, a flat shipping fee and a voucher used at checkout.
-- Stock is taken in one transaction when the customer pays (start_payment) and given back
-- when the payment fails or the order is refunded (release_order_stock).

-- ---------------------------------------------------------------------------
-- products: slug and category
-- ---------------------------------------------------------------------------
alter table public.products
  add column slug     text,
  add column category text;

update public.products set slug = id where slug is null;
update public.products set category = 'tops' where category is null;

alter table public.products
  alter column slug set not null,
  alter column category set not null,
  add constraint products_category_check
    check (category in ('tops', 'bottoms', 'outerwear', 'accessories'));

create unique index products_slug_idx on public.products (slug);
create index products_category_idx on public.products (category);

-- ---------------------------------------------------------------------------
-- product_variants: what is actually sold, with its stock
-- ---------------------------------------------------------------------------
create table public.product_variants (
  id          text primary key,
  product_id  text not null references public.products (id) on delete cascade,
  size        text not null,
  color       text not null,
  -- A CSS colour for the swatch; the name above is what the customer reads.
  color_hex   text not null default '#d4d4d4',
  stock       int  not null check (stock >= 0),
  sort_order  int  not null default 0,
  unique (product_id, size, color)
);

create index product_variants_product_id_idx on public.product_variants (product_id);

-- ---------------------------------------------------------------------------
-- order_items: one row per variant, with a copy of its size and colour
-- ---------------------------------------------------------------------------
alter table public.order_items drop constraint order_items_pkey;

alter table public.order_items
  add column id         uuid primary key default gen_random_uuid(),
  add column variant_id text references public.product_variants (id),
  add column size       text,
  add column color      text;

create unique index order_items_order_variant_idx on public.order_items (order_id, variant_id)
  where variant_id is not null;
create index order_items_order_id_idx on public.order_items (order_id);

-- ---------------------------------------------------------------------------
-- orders: recipient, shipping fee, and stock bookkeeping
-- ---------------------------------------------------------------------------
-- `total_paid_minor` stays the goods total after any points discount: it is what points are
-- earned on, so the shipping fee never earns points. `charge_minor` is what the customer pays.
alter table public.orders
  add column recipient_name    text,
  add column recipient_phone   text,
  add column shipping_address  text,
  add column shipping_minor    bigint not null default 0 check (shipping_minor >= 0),
  add column charge_minor      bigint generated always as (total_paid_minor + shipping_minor) stored,
  -- Set while the order holds stock (from start_payment until the stock is released).
  add column stock_reserved_at timestamptz,
  -- A voucher at checkout: applied before points, it never discounts the shipping fee.
  -- `selected` discounts the order but is not used yet: the customer signs its use when paying,
  -- and only then is it `used`. A selected voucher can still be removed.
  add column voucher_ownership_id   text,
  add column voucher_title          text,
  add column voucher_discount_minor bigint not null default 0 check (voucher_discount_minor >= 0),
  add column voucher_state          text check (voucher_state in ('selected', 'used')),
  add constraint orders_voucher_pair_check
    check ((voucher_ownership_id is null) = (voucher_state is null));

-- A voucher is used on one order at most (several unpaid orders may have it selected).
create unique index orders_voucher_used_idx on public.orders (voucher_ownership_id)
  where voucher_state = 'used';

-- ---------------------------------------------------------------------------
-- start_payment: pending → awaiting_payment, taking the stock in the same transaction
-- ---------------------------------------------------------------------------
-- Returns the order's status afterwards. Only a `pending` order moves, and only when every
-- line is still in stock; otherwise it raises `out_of_stock` (with the variant in the detail)
-- and nothing changes. Two customers paying for the last unit queue on the variant's row, so
-- only the first gets it. Calling it again on an order that already moved changes nothing.
create function public.start_payment(p_order_id uuid, p_provider text) returns text
  language plpgsql
  set search_path = ''
as $$
declare
  v_status text;
  v_line   record;
begin
  select status into v_status from public.orders where id = p_order_id for update;
  if v_status is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'pending' then
    return v_status;
  end if;

  for v_line in
    select variant_id, qty from public.order_items
    where order_id = p_order_id and variant_id is not null
    order by variant_id -- one lock order for every caller, so two payments can't deadlock
  loop
    update public.product_variants
      set stock = stock - v_line.qty
      where id = v_line.variant_id and stock >= v_line.qty;
    if not found then
      raise exception 'out_of_stock' using errcode = 'P0001', detail = v_line.variant_id;
    end if;
  end loop;

  update public.orders
    set status = 'awaiting_payment', payment_provider = p_provider, stock_reserved_at = now()
    where id = p_order_id;
  return 'awaiting_payment';
end;
$$;

-- ---------------------------------------------------------------------------
-- release_order_stock: gives an order's stock back, once
-- ---------------------------------------------------------------------------
-- For a failed payment or a refund. Returns whether anything was given back: a second call
-- finds `stock_reserved_at` already cleared and does nothing.
create function public.release_order_stock(p_order_id uuid) returns boolean
  language plpgsql
  set search_path = ''
as $$
declare
  v_line record;
begin
  update public.orders set stock_reserved_at = null
    where id = p_order_id and stock_reserved_at is not null;
  if not found then
    return false;
  end if;

  for v_line in
    select variant_id, qty from public.order_items
    where order_id = p_order_id and variant_id is not null
    order by variant_id
  loop
    update public.product_variants set stock = stock + v_line.qty where id = v_line.variant_id;
  end loop;
  return true;
end;
$$;

-- Only the server's service role calls these.
revoke all on function public.start_payment(uuid, text) from public, anon, authenticated;
revoke all on function public.release_order_stock(uuid) from public, anon, authenticated;
grant execute on function public.start_payment(uuid, text) to service_role;
grant execute on function public.release_order_stock(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Row level security: variants are public to read, like products
-- ---------------------------------------------------------------------------
alter table public.product_variants enable row level security;

create policy "product variants are public" on public.product_variants
  for select to anon, authenticated
  using (true);
