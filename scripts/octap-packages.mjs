// The OctaP packages the store imports. Without them nothing builds, so `check-octap-packages.mjs`
// says so in one line before `next build` or `next dev` starts (the quickstart's "before install").

/** In the order the store needs them: the server SDK, the browser SDK, the shared rules. */
export const OCTAP_PACKAGES = ["@octap/sdk", "@octap/browser-sdk", "@octap/contracts"];

/** The OctaP packages `isInstalled` doesn't find. */
export function missingOctapPackages(isInstalled) {
  return OCTAP_PACKAGES.filter((name) => !isInstalled(name));
}

/** What to print when some are missing: which ones, and the command that installs all three. */
export function missingPackagesMessage(missing) {
  return [
    `OctaP packages are not installed: ${missing.join(", ")}.`,
    "The store talks to OctaP through them. Install them, then build again:",
    `  npm install ${OCTAP_PACKAGES.join(" ")}`,
  ].join("\n");
}
