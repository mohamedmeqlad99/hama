import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The old Vercel address sends visitors to the real domain.
  // The Android app download, and the Digital Asset Links file that verifies it.
  async headers() {
    return [
      { source: "/hama.apk", headers: [
        { key: "Content-Type", value: "application/vnd.android.package-archive" },
        { key: "Content-Disposition", value: "attachment; filename=\"hama.apk\"" },
        { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
      ] },
      { source: "/.well-known/assetlinks.json", headers: [{ key: "Content-Type", value: "application/json" }] },
    ];
  },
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
