import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isAuthConfigured } from "@/lib/supabase/env";

/* Session refresh, a first look at who is asking, and the admin's own address.
 *
 * This file is `middleware.ts`, which Next 16 calls the old name for
 * `proxy.ts`. It is kept on purpose. A proxy.ts always runs on Node.js, which
 * Cloudflare's adapter calls experimental and does not support, while a
 * middleware.ts runs on the edge runtime, which it does. Every page passes
 * through here, so it is no place for an experiment. Rename it, and the
 * function in it, once the adapter supports the other one.
 *
 * Three jobs:
 *
 *   1. Refresh the access token and write it back. Server Components cannot
 *      set cookies, so if this did not happen here it would not happen at all.
 *   2. An optimistic redirect, logged out away from /dashboard, logged in away
 *      from /login. Optimistic is the operative word: Next's own guidance is
 *      that this is a redirect for the common case and not a security
 *      boundary. The real checks live in the dashboard and admin layouts,
 *      next to the data they protect.
 *   3. The admin on its own address. With ADMIN_HOST set (admin.admultiply.io
 *      in production), that address serves the pages under /admin at its
 *      root, so /users there is /admin/users here, and anyone not signed in
 *      is sent to log in first. /admin on the main address then moves to it.
 *      Without ADMIN_HOST, as locally, the admin stays at /admin.
 *
 *      Sessions are per address: signing in on the admin address is its own
 *      sign in, separate from the customer site's.
 */

const PROTECTED = ["/dashboard"];
const AUTH_PAGES = ["/login", "/signup"];

const ADMIN_HOST = (process.env.ADMIN_HOST ?? "").trim().toLowerCase();

/* On the admin address, the paths that are the site's own rather than admin
   pages: the login, the sign in round trip, the API and the legal pages the
   login links to. Anything with a file extension passes too. */
const ADMIN_OWN = ["/login", "/auth/", "/api/", "/terms", "/privacy"];

/* The cookie Supabase keeps a session in, whole or in numbered pieces. */
const SESSION_COOKIE = /^sb-.+-auth-token(\.\d+)?$/;

type PendingCookie = { name: string; value: string; options: Parameters<NextResponse["cookies"]["set"]>[2] };

export async function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  const onAdminHost = ADMIN_HOST !== "" && host === ADMIN_HOST;

  // /admin on the main address moves to the admin's own one.
  if (ADMIN_HOST && !onAdminHost && (path === "/admin" || path.startsWith("/admin/"))) {
    const url = new URL(request.nextUrl.toString());
    url.protocol = "https:";
    url.host = ADMIN_HOST;
    url.port = "";
    url.pathname = path.slice("/admin".length) || "/";
    return NextResponse.redirect(url, 308);
  }

  // No Supabase configured means no accounts: leave every route alone so the
  // demo dashboard and the landing pages keep working.
  if (!isAuthConfigured) return NextResponse.next();

  /* Whether this browser arrived holding a session. Sessions run out: after
     12 hours without use, or 7 days in any case, both set in Supabase under
     Auth, Sessions. Someone who arrives with one that is over is told so on
     the login page, rather than left wondering why they are looking at it.
     Logging out clears the cookie, so they are not. */
  const hadSession = request.cookies
    .getAll()
    .some(({ name, value }) => value !== "" && SESSION_COOKIE.test(name));

  // The cookies Supabase wants written, held until the response is chosen,
  // because the response may be a rewrite or a redirect rather than next().
  let pending: PendingCookie[] = [];
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        pending = list;
      },
    },
  });

  /* Never getSession: that trusts a cookie anyone could have written.

     getClaims checks the token's signature here, with Supabase's public key,
     and renews a token that has run out. getUser asks Supabase over the
     network instead, which used to happen for every page and every call the
     dashboard makes. The difference is a session ended somewhere else: its
     token still reads as good until it runs out, an hour at most. That is
     fine for a redirect, since the layouts and the API ask getUser before
     they hand anything over.

     It is not fine for the login page, which sends signed in people away: the
     dashboard would send them straight back. Nor for the admin. Both ask. */
  const certain = onAdminHost || AUTH_PAGES.some((p) => path.startsWith(p));
  const user = certain
    ? (await supabase.auth.getUser()).data.user
    : ((await supabase.auth.getClaims()).data?.claims ?? null);

  const finish = (response: NextResponse) => {
    pending.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
    if (onAdminHost) response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  };
  const redirect = (pathname: string, next?: string) => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    url.search = "";
    if (next) url.searchParams.set("next", next);
    if (pathname === "/login" && next && hadSession) url.searchParams.set("ended", "1");
    return finish(NextResponse.redirect(url));
  };

  if (onAdminHost) {
    if (path === "/signup" || path.startsWith("/signup/")) return redirect("/login");
    if (user && AUTH_PAGES.some((p) => path.startsWith(p))) return redirect("/");

    const own = ADMIN_OWN.some((p) => path === p || path.startsWith(p)) || /\.[a-z0-9]+$/i.test(path);
    if (own) return finish(NextResponse.next({ request }));

    // Old links with /admin in them still land.
    if (path === "/admin" || path.startsWith("/admin/")) {
      const url = request.nextUrl.clone();
      url.pathname = path.slice("/admin".length) || "/";
      return finish(NextResponse.redirect(url));
    }

    if (!user) return redirect("/login", path + request.nextUrl.search);

    // The admin layout still checks the role, and answers 404 to anyone who
    // is signed in without it.
    const url = request.nextUrl.clone();
    url.pathname = path === "/" ? "/admin" : `/admin${path}`;
    return finish(NextResponse.rewrite(url, { request }));
  }

  if (!user && PROTECTED.some((p) => path.startsWith(p))) {
    // Remember where they were headed so the login can finish the journey.
    return redirect("/login", path);
  }

  if (user && AUTH_PAGES.some((p) => path.startsWith(p))) {
    /* Already signed in, so skip the form, but still finish the journey a
       link asked for: "Get Creator" on the pricing page sends people to
       /signup?next=/dashboard/checkout/creator. Only dashboard paths are honoured,
       so this cannot be used to bounce someone off the site. */
    const wanted = request.nextUrl.searchParams.get("next") ?? "";
    return redirect(/^\/dashboard(\/[A-Za-z0-9_-]+)*$/.test(wanted) ? wanted : "/dashboard");
  }

  return finish(NextResponse.next({ request }));
}

export const config = {
  // Everything except static assets and image files. The negative lookahead is
  // what keeps this off the hot path for the hundreds of chunks a page pulls.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\.(?:svg|png|jpg|jpeg|gif|webp|mp4|m4a)$).*)"],
};
