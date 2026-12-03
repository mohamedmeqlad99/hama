import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The old Vercel address sends visitors to the real domain.
  async redirects() {
    return [{ source: "/:path*", has: [{ type: "host", value: "hama-alpha-two.vercel.app" }], destination: "https://hamma.site/:path*", permanent: true }];
  },
  partialPrefetching: true,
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
