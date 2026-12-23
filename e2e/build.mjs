/* npm run e2e:build. The site as the browser tests need it, for whichever
   host E2E_HOST says. */
import { spawnSync } from "node:child_process";
import { TEST_ENV } from "./env.mjs";

const { status } = spawnSync(process.env.E2E_HOST === "cloudflare" ? "npm run cf:build" : "npx next build", {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, ...TEST_ENV },
});
process.exit(status ?? 1);
