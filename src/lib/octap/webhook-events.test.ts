import { describe, expect, it } from "vitest";

import { effectOf } from "./webhook-events";

describe("effectOf", () => {
  it("fails a points spend OctaP will never confirm", () => {
    expect(
      effectOf("credits.redemption.failed", {
        transactionId: "tx-1",
        organizationEndUserId: "m-1",
        pointsAmount: 500,
        failureCode: "NOT_SIGNED",
      }),
    ).toEqual({ memberId: "m-1", matches: [{ column: "transaction_id", value: "tx-1", status: "FAILED" }] });
  });

  it("only stores the events no store screen shows", () => {
    for (const type of ["membership.level.changed", "membership.settings.changed", "member.created", "voucher.member_expiring"]) {
      expect(effectOf(type, { organizationEndUserId: "m-1" })).toEqual({ memberId: null, matches: [] });
    }
  });
});
