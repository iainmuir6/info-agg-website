import type { NextConfig } from "next";
import { ASSISTANT_ORIGIN } from "./lib/assistant-frame";

const nextConfig: NextConfig = {
  // Only the site itself and Assistant may frame it.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "Content-Security-Policy", value: `frame-ancestors 'self' ${ASSISTANT_ORIGIN}` }],
      },
    ];
  },
};

export default nextConfig;
