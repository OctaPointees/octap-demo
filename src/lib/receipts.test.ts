import { describe, expect, it } from "vitest";

import { voucherReceiptUrl } from "./receipts";

describe("voucherReceiptUrl", () => {
  it("puts the serial under /r/ on the receipt site", () => {
    expect(voucherReceiptUrl("https://me.octap.biz", "TC-BACKUP-30K-0001")).toBe(
      "https://me.octap.biz/r/TC-BACKUP-30K-0001",
    );
  });

  it("drops a trailing slash on the base and encodes the serial", () => {
    expect(voucherReceiptUrl("https://me.example.test/", "A B/1")).toBe("https://me.example.test/r/A%20B%2F1");
  });
});
