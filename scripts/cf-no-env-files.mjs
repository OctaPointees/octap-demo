// Stops a Cloudflare deploy from this machine while .env files are present: the OpenNext build
// bundles every .env file it finds into the worker, which would ship local secrets. Deploys run
// from Workers Builds (no .env files there), with the secrets set in the Cloudflare dashboard.
import { readdirSync } from "node:fs";

const found = readdirSync(".").filter((f) => f === ".env" || (f.startsWith(".env.") && f !== ".env.example"));
if (found.length > 0) {
  console.error(
    `Refusing to build for deploy: ${found.join(", ")} would be bundled into the worker.\n` +
      "Deploy through Workers Builds, or move those files out of the project first.",
  );
  process.exit(1);
}
