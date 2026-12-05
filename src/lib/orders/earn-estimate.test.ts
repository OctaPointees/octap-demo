import { describe, expect, it } from "vitest";

import { earnMultiplierBps, estimateEarn, formatEarnPercent, formatMultiplier } from "@/lib/orders/earn-estimate";

describe("estimateEarn", () => {
  const onePercent = { earnBps: 100, campaign: null };

  it("earns the rate on the goods total", () => {
    // 7.479.000 ₫ of goods at 1%: the 74,790 points a paid demo order earned
    expect(estimateEarn(7_479_000, onePercent)).toBe(74_790);
  });

  it("rounds down to whole points", () => {
    expect(estimateEarn(199, onePercent)).toBe(1);
  });

  it("earns nothing on a fully discounted order", () => {
    expect(estimateEarn(0, onePercent)).toBe(0);
  });

  it("applies a live campaign's multiplier", () => {
    expect(estimateEarn(100_000, { earnBps: 100, campaign: { name: "Double", multiplierBps: 20_000 } })).toBe(2_000);
  });

  it("applies the customer's level", () => {
    expect(estimateEarn(100_000, onePercent, { name: "Gold", multiplierBps: 15_000 })).toBe(1_500);
    // a level with no extra points changes nothing
    expect(estimateEarn(100_000, onePercent, { name: "Member", multiplierBps: 10_000 })).toBe(1_000);
  });

  it("adds the campaign's and the level's extras, as OctaP does", () => {
    // 2x and 1.5x give 2.5x, not 3x
    const double = { earnBps: 100, campaign: { name: "Double", multiplierBps: 20_000 } };
    expect(earnMultiplierBps(double, { name: "Gold", multiplierBps: 15_000 })).toBe(25_000);
    expect(estimateEarn(100_000, double, { name: "Gold", multiplierBps: 15_000 })).toBe(2_500);
  });

  it("caps the whole boost at 10x", () => {
    const big = { earnBps: 100, campaign: { name: "Mega", multiplierBps: 80_000 } };
    expect(earnMultiplierBps(big, { name: "Diamond", multiplierBps: 50_000 })).toBe(100_000);
    expect(estimateEarn(100_000, big, { name: "Diamond", multiplierBps: 50_000 })).toBe(10_000);
  });
});

describe("formatMultiplier", () => {
  it("drops trailing zeros", () => {
    expect(formatMultiplier(15_000)).toBe("1.5×");
    expect(formatMultiplier(20_000)).toBe("2×");
  });
});

describe("formatEarnPercent", () => {
  it("drops trailing zeros", () => {
    expect(formatEarnPercent(100)).toBe("1%");
    expect(formatEarnPercent(50)).toBe("0.5%");
    expect(formatEarnPercent(125)).toBe("1.25%");
  });
});
