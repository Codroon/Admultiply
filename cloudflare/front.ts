/* What a visitor reaches first, wherever they are. Set up in wrangler.jsonc.

   Public pages are the same for everyone and already made, so they are
   answered right here, near the visitor. Everything else goes on to
   cloudflare/server.ts, next to the database. Both are the same build. */

// Made by the build, so it is an error before one and not after.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore
import site from "../.open-next/worker.js";

/* A page missing from this list still works, only slower, so it is a list of
   what is known to be safe here and not of what has to go on. That includes
   files of a release this part does not have yet, for the few seconds a
   release takes: the server is updated first. */
const HERE = new Set([
  "/",
  "/pricing",
  "/login",
  "/signup",
  "/terms",
  "/privacy",
  "/refund-policy",
  "/icon.png",
  "/apple-icon.png",
  "/_next/image",
]);

type Env = { SERVER: { fetch(request: Request): Promise<Response> }; ADMIN_HOST?: string };

const front = {
  fetch(request: Request, env: Env, ctx: unknown): Promise<Response> {
    const { hostname, pathname } = new URL(request.url);
    // The admin's address has its own pages at the same paths.
    const here = HERE.has(pathname) && hostname !== env.ADMIN_HOST;
    return here ? site.fetch(request, env, ctx) : env.SERVER.fetch(request);
  },
};

export default front;
