/* What Cloudflare runs: the site, and one daily job.

   The site is made by `npm run cf:build`, so the import below does not exist
   until then. */

// Made by the build, so it is an error before one and not after.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import site from "../.open-next/worker.js";

type Context = { waitUntil(work: Promise<unknown>): void; passThroughOnException(): void };

const worker = {
  fetch: site.fetch,

  /* Free Supabase projects go to sleep after a week without a visit. This is
     the visit. An error here shows as a failed run in Cloudflare. */
  async scheduled(_event: unknown, env: unknown, ctx: Context) {
    const res: Response = await site.fetch(new Request("https://admultiply.io/api/keepalive"), env, ctx);
    if (!res.ok) throw new Error(`keepalive answered ${res.status}`);
  },
};

export default worker;
