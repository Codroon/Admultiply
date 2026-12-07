import { supabaseServer } from "./server";

/* The signed-in person, as the product thinks of them.
 *
 * Identity lives in auth.users, which Supabase owns. Everything else, the
 * plan and the token balance, lives in public.profiles, created by a trigger
 * the moment an account appears. See supabase/migrations/0001_profiles.sql.
 *
 * Every failure here returns null rather than throwing. The dashboard has a
 * working demo path, and a missing table while the migration is still waiting
 * to be run should land someone in that rather than on an error page.
 */

export type Account = {
  id: string;
  email: string;
  name: string;
  plan: string;
  tokens: number;
  /* 'admin' is set by hand in the database. Nothing in the product grants
     it, which is the point. */
  role: string;
  /* Set by the Stripe webhook and by nothing else. `subscribed` is false for
     Free and for an account given a plan by hand. */
  subscribed: boolean;
  /** When the paid period ends, as an ISO date, or null. */
  periodEnd: string | null;
  /** True when the subscription is set to stop at periodEnd, not renew. */
  endsAtPeriodEnd: boolean;
  /** When the monthly tokens next refill for an account with no
      subscription, as an ISO date, or null. A subscriber's tokens arrive
      with each payment, so for them the date to show is periodEnd. */
  tokensRefillAt: string | null;
};

export async function currentAccount(): Promise<Account | null> {
  const supabase = await supabaseServer();
  if (!supabase) return null;

  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) return null;
  const user = auth.user;

  // The monthly allowance, if it has come due. Done in the database, for
  // the caller only, and before the balance is read so the figure shown is
  // the one they can spend. A failure here is not worth failing the page
  // for: the same renewal runs again when they next upload.
  await supabase.rpc("touch_account").then(
    () => undefined,
    () => undefined
  );

  // Every column, rather than a list. The billing columns arrive with a
  // migration, and naming one that is not there yet would fail the whole
  // read and show a paying customer as Free.
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    // Almost always the migration not having been run yet. Say which, once,
    // rather than leaving a blank dashboard and no explanation.
    console.error(
      `[account] could not read profile for ${user.id}: ${error.message}. ` +
        "Has supabase/migrations/0001_profiles.sql been run?"
    );
  }

  const fallbackName =
    (user.user_metadata?.full_name as string | undefined) ??
    (user.user_metadata?.name as string | undefined) ??
    (user.email ?? "there").split("@")[0];

  return {
    id: user.id,
    email: profile?.email ?? user.email ?? "",
    name: profile?.full_name ?? fallbackName,
    plan: profile?.plan ?? "free",
    // Three is what the migration gives a new account. Showing it when the
    // profile cannot be read keeps the dashboard honest-looking rather than
    // claiming zero, and spending still fails safely against the database.
    tokens: profile?.tokens ?? 3,
    // Fails closed. No profile row means no admin, so a missing migration
    // cannot hand the admin area to whoever happens to be signed in.
    role: profile?.role ?? "user",
    subscribed: Boolean(profile?.stripe_subscription_id),
    periodEnd: (profile?.current_period_end as string | null | undefined) ?? null,
    endsAtPeriodEnd: Boolean(profile?.cancel_at_period_end),
    tokensRefillAt: profile?.stripe_subscription_id
      ? null
      : ((profile?.tokens_renew_at as string | null | undefined) ?? null),
  };
}
