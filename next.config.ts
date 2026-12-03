import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache Components off: every data page reads live DB state through API routes.
  cacheComponents: false,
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
