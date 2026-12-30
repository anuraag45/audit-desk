import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the dynamic report in initial HTML without a JS-revealed shell.
  // Report pages are public but must not be indexed: header here, plus robots metadata on the page.
  async headers() {
    return [{ source: "/r/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
  },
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
