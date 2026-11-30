import type { NextConfig } from "next";

// Cache Components is off on purpose: OctaP routes export `runtime = 'nodejs'`
// (Cache Components forbids that) and every store page reads live data.
const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
