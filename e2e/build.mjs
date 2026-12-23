/* npm run e2e:build. The site as the browser tests need it. */
import { spawnSync } from "node:child_process";
import { TEST_ENV } from "./env.mjs";

const { status } = spawnSync("npx next build", {
  stdio: "inherit",
  shell: true,
  env: { ...process.env, ...TEST_ENV },
});
process.exit(status ?? 1);
