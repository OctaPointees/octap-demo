import type { NextConfig } from "next";

// Cache Components is off on purpose: OctaP routes export `runtime = 'nodejs'`
// (Cache Components forbids that) and every store page reads live data.
const nextConfig: NextConfig = {
  // The product images are SVG drawings served as they are; Cloudflare Workers has no
  // built-in Next.js image optimizer without a paid Images binding.
  images: { unoptimized: true },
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
