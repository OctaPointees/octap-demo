// Runs before `next build` and `next dev` (prebuild/predev), so also in Workers Builds, which runs
// `npm run build` through OpenNext. Stops with one clear message when an OctaP package is missing.
import { existsSync } from "node:fs";
import { join } from "node:path";

import { missingOctapPackages, missingPackagesMessage } from "./octap-packages.mjs";

const missing = missingOctapPackages((name) => existsSync(join("node_modules", name, "package.json")));
if (missing.length > 0) {
  console.error(missingPackagesMessage(missing));
  process.exit(1);
}
