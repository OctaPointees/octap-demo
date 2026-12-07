import { describe, expect, it } from "vitest";

import { describeDiscount, hasStarted, orderCatalog, type CatalogVoucher } from "./types";

describe("describeDiscount", () => {
  it("shows a percent without trailing zeros", () => {
    expect(describeDiscount("PERCENTAGE", "20.00")).toBe("20% off");
    expect(describeDiscount("PERCENTAGE", "12.50")).toBe("12.5% off");
    expect(describeDiscount("PERCENTAGE", "10")).toBe("10% off");
  });

  it("keeps amounts and free items as they were", () => {
    expect(describeDiscount("FIXED_AMOUNT", "50000")).toMatch(/^50\.000\s₫ off$/);
    expect(describeDiscount("FREE_ITEM", "Tote bag")).toBe("Free Tote bag");
    expect(describeDiscount("PERCENTAGE", null)).toBeNull();
  });
});

const NOW = Date.parse("2026-12-07T10:00:00Z");
const voucher = (id: string, pointsCost: number, startsAt: string | null): CatalogVoucher => ({
  id,
  title: id,
  description: null,
  pointsCost,
  discountType: null,
  discountValue: null,
  perMemberLimit: null,
  remaining: null,
  startsAt,
  expiresAt: null,
  validForDays: null,
});

describe("hasStarted", () => {
  it("is open without a start date, or from the start on", () => {
    expect(hasStarted(voucher("a", 0, null), NOW)).toBe(true);
    expect(hasStarted(voucher("a", 0, "2026-12-07T10:00:00Z"), NOW)).toBe(true);
    expect(hasStarted(voucher("a", 0, "2026-12-01T00:00:00Z"), NOW)).toBe(true);
  });

  it("is not open before the start", () => {
    expect(hasStarted(voucher("a", 0, "2026-12-07T10:00:01Z"), NOW)).toBe(false);
  });
});

describe("orderCatalog", () => {
  it("lists open vouchers cheapest first, then scheduled ones soonest first", () => {
    const list = [
      voucher("later", 10, "2026-12-20T00:00:00Z"),
      voucher("pricey", 500, null),
      voucher("soon", 1, "2026-12-08T00:00:00Z"),
      voucher("cheap", 50, "2026-12-01T00:00:00Z"),
    ];
    expect(orderCatalog(list, NOW).map((v) => v.id)).toEqual(["cheap", "pricey", "soon", "later"]);
  });
});
