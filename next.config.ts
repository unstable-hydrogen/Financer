import type { NextConfig } from "next";

// The Content-Security-Policy is set per request in src/proxy.ts because it needs a nonce.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    // Loan documents may be up to 4 MB.
    serverActions: { bodySizeLimit: "4.5mb" },
    // Holds back whatever is sent while offline, and sends it once the connection returns.
    useOffline: true,
    // Pages are loaded in full once the mouse reaches their link. After this many seconds they are
    // loaded again, so that no old amounts are shown. Saving anything clears them at once.
    staleTimes: { static: 30, dynamic: 0 },
  },
  turbopack: {
    root: import.meta.dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/(.*)", headers: securityHeaders },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'" },
        ],
      },
    ];
  },
};

export default nextConfig;
