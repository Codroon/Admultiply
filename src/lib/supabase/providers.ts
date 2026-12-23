import { SUPABASE_ANON_KEY, SUPABASE_URL, isAuthConfigured } from "./env";

/* Which sign in methods this project actually has switched on.
 *
 * Asked when the site is built rather than hard coded, so the Google button
 * can never be there while the provider is off. A button that reliably errors
 * is worse than no button. After switching a provider on or off in the
 * Supabase dashboard, release the site again and the login page follows.
 */
export async function enabledProviders(): Promise<{ google: boolean }> {
  if (!isAuthConfigured) return { google: false };
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: SUPABASE_ANON_KEY },
    });
    if (!res.ok) return { google: false };
    const body = (await res.json()) as { external?: Record<string, boolean> };
    return { google: Boolean(body.external?.google) };
  } catch {
    // Never let a sign in page fail because this lookup did.
    return { google: false };
  }
}
