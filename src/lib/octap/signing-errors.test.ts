import { describe, expect, it } from "vitest";

import { signingProblem } from "./signing-errors";

describe("signingProblem", () => {
  it("words a refused signature and a missing signer plainly", () => {
    expect(signingProblem("signing-refused")?.title).toBe("OctaP didn't approve this step");
    expect(signingProblem("signer-unavailable")?.title).toBe("Approving isn't available right now");
  });

  it("leaves every other code to the caller", () => {
    expect(signingProblem("session-expired")).toBeNull();
    expect(signingProblem("outcome-unknown")).toBeNull();
  });
});
