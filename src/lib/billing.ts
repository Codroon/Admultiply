import Stripe from "stripe";
import { PLANS, type PlanId } from "@/lib/plans";

/* Stripe, and how a plan in this product maps onto a price in Stripe.
 *
 * Server only. The secret key has no NEXT_PUBLIC_ prefix and this file is
 * imported by route handlers alone.
 *
 * Prices are found by lookup key rather than by id. An id is different in
 * test mode and in live mode and would have to be copied into settings for
 * each plan in each mode; a lookup key is a name we choose, the same in both,
 * so going live is a change of secret key and nothing else. The keys are
 * created by scripts/stripe-setup.mjs.
 */

let client: Stripe | null = null;

export function stripe(): Stripe | null {
  if (client) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  client = new Stripe(key, {
    appInfo: { name: "AdMultiply" },
    // A checkout click waits on this. Two tries is enough to ride out a
    // blip without leaving someone staring at a spinner.
    maxNetworkRetries: 2,
    // Cloudflare speaks fetch, and so does every other host we might be on.
    httpClient: Stripe.createFetchHttpClient(),
    timeout: 20000,
  });
  return client;
}

/* The key a browser shows Stripe's payment form with. Public, unlike the one
 * above, and useless without it. The two come in pairs, test with test and
 * live with live, and a mixed pair would fail in front of the customer. So a
 * wrong one counts as none, and paying goes through Stripe's own page, which
 * needs no such key. */
export function publicKey(): string | null {
  const key = process.env.STRIPE_PUBLISHABLE_KEY ?? "";
  if (!key) return null;
  const live = /^[sr]k_live_/.test(process.env.STRIPE_SECRET_KEY ?? "");
  if (key.startsWith(live ? "pk_live_" : "pk_test_")) return key;
  console.error("[billing] the public Stripe key is not from the same mode as the secret one");
  return null;
}

/* Stripe's form, to sit on a white card of ours. The part with the card
 * number is drawn in Stripe's own style, since Stripe is the seller. */
export const FORM_LOOK: Stripe.Checkout.SessionCreateParams.BrandingSettings = {
  display_name: "AdMultiply",
  background_color: "#ffffff",
  button_color: "#f97316",
  border_style: "rounded",
  font_family: "inter",
};

/** The plans that are sold, as opposed to the one that is given. */
export const PAID_PLANS: PlanId[] = PLANS.filter((p) => p.price > 0).map((p) => p.id);

export const isPaidPlan = (plan: string): plan is PlanId =>
  (PAID_PLANS as string[]).includes(plan);

export const lookupKey = (plan: PlanId) => `admultiply_${plan}_monthly`;

/** Which of our plans a Stripe price is, or null if it is not one of ours. */
export function planForPrice(price: Stripe.Price | null | undefined): PlanId | null {
  const key = price?.lookup_key ?? "";
  const named = PAID_PLANS.find((p) => lookupKey(p) === key);
  if (named) return named;
  // A price can lose its lookup key if someone reassigns it in the Stripe
  // dashboard. The setup script also writes the plan into metadata, so a
  // paying customer is still recognised.
  const tagged = price?.metadata?.plan ?? "";
  return isPaidPlan(tagged) ? tagged : null;
}

export async function priceForPlan(api: Stripe, plan: PlanId): Promise<Stripe.Price | null> {
  const found = await api.prices.list({
    lookup_keys: [lookupKey(plan)],
    active: true,
    limit: 1,
  });
  return found.data[0] ?? null;
}

/* The portal configuration the setup script made, which is the one that lets
 * a customer move between our plans. Found by its tag, once, and remembered.
 * Undefined means "use the account's default portal", which still lets a
 * customer cancel and change their card. */
let portalConfig: string | undefined;
let portalLooked = false;

export async function portalConfiguration(api: Stripe): Promise<string | undefined> {
  if (portalLooked) return portalConfig;
  try {
    const list = await api.billingPortal.configurations.list({ active: true, limit: 20 });
    portalConfig = list.data.find((c) => c.metadata?.app === "admultiply")?.id;
    portalLooked = true;
  } catch {
    // Not remembered, so the next request looks again.
  }
  return portalConfig;
}

/** A subscription in one of these states is one the customer is paying for,
    or is being chased for, and keeps its plan. */
export const KEEPS_PLAN = new Set(["active", "trialing", "past_due"]);
/** In one of these it is over. */
export const ENDED = new Set(["canceled", "unpaid", "incomplete_expired"]);
