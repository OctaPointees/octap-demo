import { describe, expect, it } from "vitest";

import { missingOctapPackages, missingPackagesMessage, OCTAP_PACKAGES } from "./octap-packages.mjs";

describe("missingOctapPackages", () => {
  it("names the three packages the store imports", () => {
    expect(OCTAP_PACKAGES).toEqual(["@octap/sdk", "@octap/browser-sdk", "@octap/contracts"]);
  });

  it("returns nothing when every package is installed", () => {
    expect(missingOctapPackages(() => true)).toEqual([]);
  });

  it("returns the missing ones, in the order the store needs them", () => {
    const installed = new Set(["@octap/browser-sdk"]);
    expect(missingOctapPackages((name) => installed.has(name))).toEqual(["@octap/sdk", "@octap/contracts"]);
  });
});

describe("missingPackagesMessage", () => {
  it("says which packages are missing and gives the one command that installs all three", () => {
    const message = missingPackagesMessage(["@octap/sdk"]);
    expect(message).toContain("OctaP packages are not installed: @octap/sdk");
    expect(message).toContain("npm install @octap/sdk @octap/browser-sdk @octap/contracts");
  });
});
