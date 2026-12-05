-- ---------------------------------------------------------------------------
-- Voucher returns: a refunded order gives its used vouchers back (OCT-263)
-- ---------------------------------------------------------------------------
-- A used voucher stays used, on chain too. When its order is refunded, the store asks OctaP to
-- reissue it: the customer gets a new voucher of the same kind, with no points and no stock.
-- OctaP does it once per used voucher. One it refuses (its catalog expires within a day, say)
-- doesn't stop the refund: it is recorded as not returned, with OctaP's reason.

-- every reissue goes through recordOp like any other OctaP write
alter table public.octap_ops drop constraint octap_ops_kind_check;
alter table public.octap_ops add constraint octap_ops_kind_check
  check (kind in ('earn', 'redeem_reserve', 'redeem_finalize', 'reverse', 'voucher_claim', 'voucher_use',
                  'verify_customer', 'voucher_reissue'));

alter table public.order_vouchers
  -- `returned`: reissued, as `returned_ownership_id` (null when OctaP reports it was already
  -- reissued by an earlier attempt; `return_note` names it). `not_returned`: OctaP refused; see
  -- `return_note`. Null until the order is refunded.
  add column return_state          text check (return_state in ('returned', 'not_returned')),
  add column returned_ownership_id text,
  add column return_note           text,
  add constraint order_vouchers_return_check
    check (returned_ownership_id is null or return_state = 'returned'),
  -- only a used voucher is given back
  add constraint order_vouchers_return_used_check check (return_state is null or state = 'used');
