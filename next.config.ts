import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  async redirects() {
    return [
      // Pre-launch: waitlist lives at the root; keep old shared links working.
      // Temporary (307) on purpose: /waitlist may become a real path at launch.
      // Not on the admin's own address, where /waitlist is the admin page.
      // Config redirects run before the proxy, so without this the admin's
      // Waitlist link would land on its Overview.
      {
        source: "/waitlist",
        destination: "/",
        permanent: false,
        missing: [{ type: "host", value: "admin\\..*" }],
      },
    ];
  },
};

export default nextConfig;
