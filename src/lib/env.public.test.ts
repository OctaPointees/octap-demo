import { describe, expect, it } from "vitest";

import { publicOctapEnvFrom } from "./env.public";

const from = (values: Record<string, string>) => publicOctapEnvFrom((name) => values[name]);

describe("publicOctapEnvFrom", () => {
  it("is null without an organization ID, so the store shows its set-up notice", () => {
    expect(from({})).toBeNull();
    expect(from({ NEXT_PUBLIC_OCTAP_ORG_ID: "   " })).toBeNull();
  });

  it("reads the organization ID and leaves the API URL to the SDK default when unset", () => {
    expect(from({ NEXT_PUBLIC_OCTAP_ORG_ID: " org-1 " })).toEqual({
      organizationId: "org-1",
      apiUrl: undefined,
      receiptUrl: "https://me.octap.biz",
    });
  });

  it("reads the API URL when set", () => {
    expect(
      from({ NEXT_PUBLIC_OCTAP_ORG_ID: "org-1", NEXT_PUBLIC_OCTAP_API_URL: "https://api.example.test " }),
    ).toEqual({ organizationId: "org-1", apiUrl: "https://api.example.test", receiptUrl: "https://me.octap.biz" });
  });

  it("reads the receipt site when set, without a trailing slash", () => {
    expect(
      from({ NEXT_PUBLIC_OCTAP_ORG_ID: "org-1", NEXT_PUBLIC_OCTAP_RECEIPT_URL: " https://me.example.test/ " })
        ?.receiptUrl,
    ).toBe("https://me.example.test");
  });
});
