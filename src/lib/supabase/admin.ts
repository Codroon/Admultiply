import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/* Supabase with the service key. Server only.
 *
 * This client is not subject to row level security or to the column grants
 * that stop a customer writing their own plan, which is exactly why it
 * exists: the Stripe webhook is the one thing allowed to change a plan, and
 * it has no signed in user to act as.
 *
 * The key has no NEXT_PUBLIC_ prefix, so Next will not put it in a browser
 * bundle. Import this from route handlers only, never from a component.
 *
 * Returns null rather than throwing when it is not configured, like the
 * other clients here, so a build without the key still renders.
 */
let client: SupabaseClient | null = null;

export function supabaseAdmin(): SupabaseClient | null {
  if (client) return client;
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
