import { describe, expect, it } from "vitest";

import { describeDiscount } from "./types";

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
