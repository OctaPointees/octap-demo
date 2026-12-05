-- ---------------------------------------------------------------------------
-- order_vouchers: up to 3 vouchers on one order
-- ---------------------------------------------------------------------------
-- An order used to carry one voucher in its own columns. Vouchers now stack, at most 3 per order
-- and at most one of each voucher kind. Amount-off vouchers come off the goods first; each
-- percent-off voucher then takes its share of what is left, within its own cap. All of an
-- order's vouchers are used on chain together, with one signature, when the customer pays.
--
-- `selected` discounts the order but is not used yet, and can still be removed. `used` means the
-- chain marked it used for this order. `orders.voucher_discount_minor` stays as the sum of the
-- order's voucher discounts, so the totals keep their meaning.
create table public.order_vouchers (
  order_id           uuid not null references public.orders (id) on delete cascade,
  ownership_id       text not null,
  -- The voucher kind. Null only on a voucher carried over from before stacking.
  voucher_id         text,
  serial_code        text,
  title              text not null,
  -- The terms the discount is computed from, kept so the order can be repriced on its own.
  discount_type      text check (discount_type in ('FIXED_AMOUNT', 'PERCENTAGE')),
  discount_value     numeric check (discount_value > 0),
  max_discount_minor bigint check (max_discount_minor > 0),
  discount_minor     bigint not null default 0 check (discount_minor >= 0),
  state              text not null check (state in ('selected', 'used')),
  -- The order it was added in: 1 to 3, so an order holds 3 vouchers at most.
  position           smallint not null check (position between 1 and 3),
  created_at         timestamptz not null default now(),
  primary key (order_id, ownership_id),
  unique (order_id, position),
  -- one of each voucher kind per order
  unique (order_id, voucher_id)
);

-- A voucher is used on one order at most (several unpaid orders may have it selected).
create unique index order_vouchers_used_idx on public.order_vouchers (ownership_id)
  where state = 'used';

alter table public.order_vouchers enable row level security;

-- The single voucher of an existing order becomes its first.
insert into public.order_vouchers (order_id, ownership_id, title, discount_minor, state, position)
  select id, voucher_ownership_id, coalesce(voucher_title, 'Voucher'), voucher_discount_minor, voucher_state, 1
  from public.orders
  where voucher_ownership_id is not null;

drop index public.orders_voucher_used_idx;
alter table public.orders
  drop constraint orders_voucher_pair_check,
  drop column voucher_ownership_id,
  drop column voucher_title,
  drop column voucher_state;

-- ---------------------------------------------------------------------------
-- release_stale_holds: as in 0003, reading the order's vouchers from order_vouchers
-- ---------------------------------------------------------------------------
-- A pending order whose vouchers are already used on chain keeps its hold: the customer has
-- spent them on these goods and is about to pay.
create or replace function public.release_stale_holds(p_pending_after interval, p_awaiting_after interval)
  returns integer
  language plpgsql
  set search_path = ''
as $$
declare
  v_order    record;
  v_released integer := 0;
begin
  for v_order in
    select o.id, o.status from public.orders o
    where o.stock_reserved_at is not null
      and (
        (o.status = 'pending' and o.stock_reserved_at < now() - p_pending_after
          and not exists (
            select 1 from public.order_vouchers v where v.order_id = o.id and v.state = 'used'
          ))
        or (o.status = 'awaiting_payment' and o.stock_reserved_at < now() - p_awaiting_after)
      )
    order by o.id
    for update of o skip locked
  loop
    if v_order.status = 'awaiting_payment' then
      update public.orders set status = 'payment_failed' where id = v_order.id;
    end if;
    if public.release_order_stock(v_order.id) then
      v_released := v_released + 1;
    end if;
  end loop;
  return v_released;
end;
$$;

revoke all on function public.release_stale_holds(interval, interval) from public, anon, authenticated;
grant execute on function public.release_stale_holds(interval, interval) to service_role;
