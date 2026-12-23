import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(__dirname),
  },
  experimental: {
    // How long the browser keeps a page it fetched ahead of a press, in
    // seconds. The default is 5 minutes, after which the first press waits
    // again. Dashboard pages carry no data of their own, so an older copy is
    // as good as a new one, and a deploy replaces them all.
    staleTimes: { static: 1800 },
  },
  images: {
    // Only our own pictures. Anything wider lets a stranger resize pictures
    // here until the month's allowance is gone.
    localPatterns: [{ pathname: "/product/**", search: "" }],
  },
  async redirects() {
    return [
      // The waitlist was the homepage until launch and is archived now, so
      // links people shared to it land on the homepage. Temporary (307) on
      // purpose: /waitlist may become a real path again.
      // Not on the admin's own address, where /waitlist is the admin page.
      // Config redirects run before middleware.ts, so without this the admin's
      // Waitlist link would land on its Overview.
      {
        source: "/waitlist",
        destination: "/",
        permanent: false,
        missing: [{ type: "host", value: "admin\\..*" }],
      },
      // Where the landing page was parked for review before launch.
      {
        source: "/preview",
        destination: "/",
        permanent: false,
        missing: [{ type: "host", value: "admin\\..*" }],
      },
    ];
  },
};

export default nextConfig;
