/* npm run cf:build. The site, packed for Cloudflare into .open-next.

   Only from a clean copy of the code, as GitHub has. OpenNext reads any .env
   file it finds and writes what is in it into the program it makes, so a
   build on a laptop would upload that laptop's keys as part of the site. */

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";

const found = readdirSync(".").filter((f) => /^\.env(\.|$)/.test(f) || /^\.dev\.vars/.test(f));
if (found.length) {
  console.error(`Not building: ${found.join(", ")} would end up inside the site. Build from a clean copy.`);
  process.exit(1);
}

const run = (command) => {
  const { status } = spawnSync(`npx opennextjs-cloudflare ${command}`, { stdio: "inherit", shell: true });
  if (status !== 0) process.exit(status ?? 1);
};

run("build");

/* Puts the pages that are already made next to the images, where the site
   looks for them. Without it nothing breaks, it only gets slow: every visit
   makes the page again. So it is checked. */
run("populateCache local");
if (!existsSync(".open-next/assets/cdn-cgi/_next_cache")) {
  console.error("The ready made pages are missing from .open-next/assets.");
  process.exit(1);
}
