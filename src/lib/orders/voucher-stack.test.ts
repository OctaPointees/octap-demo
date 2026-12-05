import { describe, expect, it } from "vitest";

import { readVoucherTerms, stackDiscounts, stackedTotal, type VoucherTerms } from "@/lib/orders/voucher-stack";

const fixed = (value: number): VoucherTerms => ({ discountType: "FIXED_AMOUNT", discountValue: value, maxDiscountMinor: null });
const pct = (value: number, cap: number | null = null): VoucherTerms => ({
  discountType: "PERCENTAGE",
  discountValue: value,
  maxDiscountMinor: cap,
});

describe("readVoucherTerms", () => {
  it("reads an amount off and a capped percent off", () => {
    expect(readVoucherTerms({ discountType: "FIXED_AMOUNT", discountValue: "20000.00" }, 150_000)).toEqual({
      ok: true,
      terms: fixed(20_000),
    });
    expect(
      readVoucherTerms({ discountType: "PERCENTAGE", discountValue: "15", terms: { maxDiscountVnd: 50_000 } }, 150_000),
    ).toEqual({ ok: true, terms: pct(15, 50_000) });
  });

  it("refuses below the minimum order and a voucher that isn't money off", () => {
    const min = { discountType: "FIXED_AMOUNT", discountValue: "20000", terms: { minOrderVnd: 300_000 } };
    expect(readVoucherTerms(min, 299_000)).toMatchObject({ ok: false });
    expect(readVoucherTerms(min, 300_000)).toMatchObject({ ok: true });
    expect(readVoucherTerms({ discountType: "FREE_ITEM", discountValue: null }, 300_000)).toMatchObject({ ok: false });
  });
});

describe("stackDiscounts", () => {
  it("takes an amount off, at most the goods", () => {
    expect(stackDiscounts(150_000, [fixed(20_000)])).toEqual([20_000]);
    expect(stackDiscounts(150_000, [fixed(500_000)])).toEqual([150_000]);
  });

  it("rounds a percent down and keeps it within its cap", () => {
    expect(stackDiscounts(199_999, [pct(15)])).toEqual([29_999]);
    expect(stackDiscounts(1_000_000, [pct(15, 50_000)])).toEqual([50_000]);
  });

  it("takes amounts off first, then each percent of what is left", () => {
    // 10% of 200.000 ₫ less 50.000 ₫, whichever order they were added in
    expect(stackDiscounts(200_000, [pct(10), fixed(50_000)])).toEqual([15_000, 50_000]);
    expect(stackDiscounts(200_000, [fixed(50_000), pct(10)])).toEqual([50_000, 15_000]);
  });

  it("applies percents one after another, in the order added", () => {
    // 10% of 200.000 = 20.000, then 20% of the 180.000 left = 36.000
    expect(stackDiscounts(200_000, [pct(10), pct(20)])).toEqual([20_000, 36_000]);
    expect(stackDiscounts(200_000, [pct(20), pct(10)])).toEqual([40_000, 16_000]);
  });

  it("never takes off more than the goods", () => {
    expect(stackDiscounts(100_000, [fixed(70_000), fixed(70_000), pct(50)])).toEqual([70_000, 30_000, 0]);
    expect(stackedTotal(100_000, [fixed(70_000), fixed(70_000), pct(50)])).toBe(100_000);
  });
});
