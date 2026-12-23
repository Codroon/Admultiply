/* npm run cf:build. The site, packed for Cloudflare into .open-next.

   Only from a clean copy of the code, as GitHub has. OpenNext reads any .env
   file it finds and writes what is in it into the program it makes, so a
   build on a laptop would upload that laptop's keys as part of the site. */

import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const found = readdirSync(".").filter((f) => /^\.env(\.|$)/.test(f) || /^\.dev\.vars/.test(f));
if (found.length) {
  console.error(`Not building: ${found.join(", ")} would end up inside the site. Build from a clean copy.`);
  process.exit(1);
}

const { status } = spawnSync("npx opennextjs-cloudflare build", { stdio: "inherit", shell: true });
process.exit(status ?? 1);
