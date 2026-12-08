import type { LoyaltyTransactionDto } from "@octap/sdk";
import { describe, expect, it } from "vitest";

import { direction, historyLabel, signedPoints } from "./history";

function tx(overrides: Partial<LoyaltyTransactionDto>): LoyaltyTransactionDto {
  return {
    id: "t1",
    organizationId: "o1",
    organizationEndUserId: "m1",
    transactionType: "EARN",
    pointsAmount: 400,
    idempotencyKey: "k1",
    status: "CONFIRMED",
    ledger: null,
    createdAt: "2026-12-08T07:10:00.000Z",
    updatedAt: "2026-12-08T07:10:00.000Z",
    ...overrides,
  } as LoyaltyTransactionDto;
}

describe("history rows", () => {
  it("shows a refunded earn as points taken back", () => {
    const row = tx({ transactionType: "REVERSAL", metadata: { reversedTransactionType: "EARN" } });
    expect(direction(row)).toBe("out");
    expect(historyLabel(row)).toBe("Points taken back (refund)");
    expect(signedPoints(row)).toBe("−400");
  });

  it("shows a reversed redeem as points returned", () => {
    const row = tx({ transactionType: "REVERSAL", pointsAmount: 200, metadata: { reversedTransactionType: "REDEEM" } });
    expect(direction(row)).toBe("in");
    expect(historyLabel(row)).toBe("Points returned");
    expect(signedPoints(row)).toBe("+200");
  });

  it("gives no sign to a reversal that doesn't say what it undid", () => {
    const row = tx({ transactionType: "REVERSAL", metadata: null });
    expect(direction(row)).toBeNull();
    expect(historyLabel(row)).toBe("Reversed");
    expect(signedPoints(row)).toBe("400");
  });

  it("keeps earns in and redeems and expiries out", () => {
    expect(signedPoints(tx({}))).toBe("+400");
    expect(signedPoints(tx({ transactionType: "REDEEM", pointsAmount: 150 }))).toBe("−150");
    expect(signedPoints(tx({ transactionType: "EXPIRY", pointsAmount: 20 }))).toBe("−20");
  });
});
