-- OCT-399 review: stock is held from the start of Pay, and a hold nobody pays is released.
--
-- Pay first holds the order's stock (hold_order_stock), and only then uses a chosen voucher on
-- chain, so a voucher is never spent on an order whose items sold out. start_payment keeps a hold
-- it finds instead of taking the stock twice. release_stale_holds gives back the stock of orders
-- nobody paid: a pending order held for 15 minutes (the voucher step was abandoned), and an order
-- left at the payment provider for 30 minutes (VNPay's own payment window is 15), which also
-- becomes payment_failed.

-- ---------------------------------------------------------------------------
-- hold_order_stock: takes a pending order's stock without moving the order
-- ---------------------------------------------------------------------------
-- Returns 'held' when the order holds its stock (now or already), or the order's status when it
-- is no longer pending. Holding again restarts the hold's clock, so a customer who comes back to
-- sign the voucher keeps the goods while signing. Raises out_of_stock (variant in the detail) and
-- changes nothing when a line can't be covered.
create function public.hold_order_stock(p_order_id uuid) returns text
  language plpgsql
  set search_path = ''
as $$
declare
  v_status   text;
  v_reserved timestamptz;
  v_line     record;
begin
  select status, stock_reserved_at into v_status, v_reserved
    from public.orders where id = p_order_id for update;
  if v_status is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'pending' then
    return v_status;
  end if;
  if v_reserved is not null then
    update public.orders set stock_reserved_at = now() where id = p_order_id;
    return 'held';
  end if;

  for v_line in
    select variant_id, qty from public.order_items
    where order_id = p_order_id and variant_id is not null
    order by variant_id -- the same lock order as start_payment and release_order_stock
  loop
    update public.product_variants
      set stock = stock - v_line.qty
      where id = v_line.variant_id and stock >= v_line.qty;
    if not found then
      raise exception 'out_of_stock' using errcode = 'P0001', detail = v_line.variant_id;
    end if;
  end loop;

  update public.orders set stock_reserved_at = now() where id = p_order_id;
  return 'held';
end;
$$;

-- ---------------------------------------------------------------------------
-- start_payment: as in 0002, but keeps a hold the order already has
-- ---------------------------------------------------------------------------
create or replace function public.start_payment(p_order_id uuid, p_provider text) returns text
  language plpgsql
  set search_path = ''
as $$
declare
  v_status   text;
  v_reserved timestamptz;
  v_line     record;
begin
  select status, stock_reserved_at into v_status, v_reserved
    from public.orders where id = p_order_id for update;
  if v_status is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if v_status <> 'pending' then
    return v_status;
  end if;

  if v_reserved is null then
    for v_line in
      select variant_id, qty from public.order_items
      where order_id = p_order_id and variant_id is not null
      order by variant_id
    loop
      update public.product_variants
        set stock = stock - v_line.qty
        where id = v_line.variant_id and stock >= v_line.qty;
      if not found then
        raise exception 'out_of_stock' using errcode = 'P0001', detail = v_line.variant_id;
      end if;
    end loop;
  end if;

  -- the hold's clock restarts: the order now has the provider's window to be paid
  update public.orders
    set status = 'awaiting_payment', payment_provider = p_provider, stock_reserved_at = now()
    where id = p_order_id;
  return 'awaiting_payment';
end;
$$;

-- ---------------------------------------------------------------------------
-- release_stale_holds: gives back the stock of orders nobody paid
-- ---------------------------------------------------------------------------
-- Returns how many orders it released. A pending order whose voucher is already used on chain
-- keeps its hold: the customer has spent the voucher on these goods and is about to pay.
-- Orders locked by another payment right now are skipped and looked at next time.
create function public.release_stale_holds(p_pending_after interval, p_awaiting_after interval)
  returns integer
  language plpgsql
  set search_path = ''
as $$
declare
  v_order    record;
  v_released integer := 0;
begin
  for v_order in
    select id, status from public.orders
    where stock_reserved_at is not null
      and (
        (status = 'pending' and stock_reserved_at < now() - p_pending_after
          and voucher_state is distinct from 'used')
        or (status = 'awaiting_payment' and stock_reserved_at < now() - p_awaiting_after)
      )
    order by id
    for update skip locked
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

revoke all on function public.hold_order_stock(uuid) from public, anon, authenticated;
revoke all on function public.start_payment(uuid, text) from public, anon, authenticated;
revoke all on function public.release_stale_holds(interval, interval) from public, anon, authenticated;
grant execute on function public.hold_order_stock(uuid) to service_role;
grant execute on function public.start_payment(uuid, text) to service_role;
grant execute on function public.release_stale_holds(interval, interval) to service_role;
