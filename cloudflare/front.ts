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

/* One address, and always the secure one. Logins are kept per address, so
   someone on www would otherwise have to log in again. */
function moved(url: URL): Response | null {
  const to = new URL(url);
  if (!/(^|\.)localhost$/.test(url.hostname)) to.protocol = "https:";
  to.hostname = url.hostname.replace(/^www\./, "");
  return to.href === url.href ? null : Response.redirect(to.href, 308);
}

/* Three things Vercel does by itself. Built pages come out marked to be kept
   for a year, meant for a cache this site does not have: a browser would go
   on showing the page of an older release. Resized pictures come out with
   nothing, and are kept as long as the files they are made from, see
   public/_headers. Files themselves never pass through here. */
function finished(res: Response, picture: boolean): Response {
  const out = new Response(res.body, res);
  const keep = out.headers.get("Cache-Control");
  if (!keep || keep.includes("s-maxage")) {
    out.headers.set(
      "Cache-Control",
      picture && res.ok ? "public, max-age=14400, must-revalidate" : "private, max-age=0, must-revalidate"
    );
  }
  out.headers.set("Strict-Transport-Security", "max-age=63072000");
  return out;
}

const front = {
  async fetch(request: Request, env: Env, ctx: unknown): Promise<Response> {
    const url = new URL(request.url);
    const elsewhere = moved(url);
    if (elsewhere) return elsewhere;

    // The admin's address has its own pages at the same paths.
    const here = HERE.has(url.pathname) && url.hostname !== env.ADMIN_HOST;
    const res = await (here ? site.fetch(request, env, ctx) : env.SERVER.fetch(request));
    return finished(res, url.pathname === "/_next/image");
  },
};

export default front;
