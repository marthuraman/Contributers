import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Extra hostnames for `next dev`, such as a tunnel used to test on a phone.
  allowedDevOrigins: process.env.DEV_ALLOWED_ORIGINS?.split(","),
  async headers() {
    return [
      {
        // The Content-Security-Policy needs a fresh nonce per request, so it is set in src/proxy.ts.
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
