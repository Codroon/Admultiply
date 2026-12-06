/* Sets Stripe up for AdMultiply. Safe to run as often as you like.
 *
 *   node scripts/stripe-setup.mjs
 *   node scripts/stripe-setup.mjs --webhook https://admultiply.io/api/stripe/webhook
 *
 * It works on whichever Stripe mode the secret key belongs to, so going live
 * is running it once more with the live key. Nothing here is typed into the
 * Stripe dashboard by hand, which means test mode and live mode cannot drift
 * apart from each other or from the price list on the site.
 *
 * What it makes, and leaves alone if it is already there:
 *
 *   A product and a monthly price for each paid plan in src/lib/plans.ts.
 *   The website finds a price by its lookup key, never by its id.
 *
 *   A billing portal configuration that lets a customer change plan, change
 *   card, see invoices and cancel at the end of the period they paid for.
 *
 *   With --webhook, the endpoint Stripe reports payments to. Its signing
 *   secret is shown by Stripe exactly once, so it is written straight into
 *   .env.local as STRIPE_WEBHOOK_SECRET and never printed.
 *
 * The key is read from the environment, then .env.setup, then .env.local.
 */

import { readFileSync, existsSync, appendFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import Stripe from "stripe";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function fromFile(name, key) {
  const path = resolve(root, name);
  if (!existsSync(path)) return "";
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) continue;
    const at = line.indexOf("=");
    if (line.slice(0, at).trim() === key) {
      return line.slice(at + 1).trim().replace(/^["']|["']$/g, "");
    }
  }
  return "";
}

const secret =
  process.env.STRIPE_SECRET_KEY ||
  fromFile(".env.setup", "STRIPE_SECRET_KEY") ||
  fromFile(".env.local", "STRIPE_SECRET_KEY");

if (!secret) {
  console.error("No STRIPE_SECRET_KEY found in the environment, .env.setup or .env.local.");
  process.exit(1);
}

const live = secret.startsWith("sk_live_") || secret.startsWith("rk_live_");
const stripe = new Stripe(secret, { appInfo: { name: "AdMultiply setup" } });

/* The paid plans. Kept in step with src/lib/plans.ts and with the plans
   table in supabase/migrations/0002_launch.sql: a price is what is charged,
   so the three must say the same thing. */
const PLANS = [
  { id: "plus", name: "Free Plus+", usd: 9, tokens: 5 },
  { id: "starter", name: "Starter", usd: 16, tokens: 10 },
  { id: "creator", name: "Creator", usd: 39, tokens: 25 },
  { id: "pro", name: "Pro", usd: 69, tokens: 50 },
  { id: "business", name: "Business", usd: 99, tokens: 80 },
];

const lookupKey = (id) => `admultiply_${id}_monthly`;
const SITE = "https://admultiply.io";

/* Stripe's tax category for what is sold: software used over the internet,
   bought by a business. The account has Managed Payments on, where Stripe is
   the seller and works out sales tax and VAT itself, and it refuses to start
   a checkout for a product without one. */
const TAX_CODE = "txcd_10103001";

const EVENTS = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
];

async function ensurePrice(plan) {
  const existing = (
    await stripe.prices.list({
      lookup_keys: [lookupKey(plan.id)],
      active: true,
      limit: 1,
      expand: ["data.product"],
    })
  ).data[0];

  if (existing && existing.unit_amount === plan.usd * 100 && existing.currency === "usd") {
    const product = typeof existing.product === "object" ? existing.product : null;
    if (product && product.tax_code !== TAX_CODE && (product.tax_code?.id ?? null) !== TAX_CODE) {
      await stripe.products.update(product.id, { tax_code: TAX_CODE });
      console.log(`  ${plan.name.padEnd(12)} $${plan.usd}/mo  already there, tax category added`);
    } else {
      console.log(`  ${plan.name.padEnd(12)} $${plan.usd}/mo  already there`);
    }
    return existing;
  }

  // The product is reused when the price is being changed, so a plan stays
  // one product in Stripe however many prices it has had.
  let product = existing && typeof existing.product === "object" ? existing.product : null;
  if (!product) {
    const found = await stripe.products.search({
      query: `metadata['plan']:'${plan.id}' AND active:'true'`,
      limit: 1,
    });
    product = found.data[0] ?? null;
  }
  if (!product) {
    product = await stripe.products.create({
      name: `AdMultiply ${plan.name}`,
      description: `${plan.tokens} video tokens a month. Hi-res videos, no watermark.`,
      tax_code: TAX_CODE,
      metadata: { plan: plan.id, app: "admultiply" },
    });
  } else if ((product.tax_code?.id ?? product.tax_code) !== TAX_CODE) {
    await stripe.products.update(product.id, { tax_code: TAX_CODE });
  }

  // A price cannot be edited. A new one is made and the lookup key moves to
  // it, so new customers pay the new price and anyone already subscribed
  // stays on what they agreed to.
  const price = await stripe.prices.create({
    product: product.id,
    currency: "usd",
    unit_amount: plan.usd * 100,
    recurring: { interval: "month" },
    lookup_key: lookupKey(plan.id),
    transfer_lookup_key: true,
    metadata: { plan: plan.id, app: "admultiply" },
  });
  console.log(
    `  ${plan.name.padEnd(12)} $${plan.usd}/mo  ${existing ? "price changed, key moved to the new one" : "created"}`
  );
  return price;
}

async function ensurePortal(prices) {
  const features = {
    customer_update: { enabled: true, allowed_updates: ["email", "address", "tax_id"] },
    invoice_history: { enabled: true },
    payment_method_update: { enabled: true },
    // At the end of the period, so a customer keeps what they paid for. This
    // is what the Terms and the pricing FAQ both promise.
    subscription_cancel: { enabled: true, mode: "at_period_end" },
    subscription_update: {
      enabled: true,
      default_allowed_updates: ["price"],
      // An upgrade is charged for straight away, for the part of the month
      // that is left, and its extra tokens arrive straight away to match.
      proration_behavior: "always_invoice",
      products: prices.map((p) => ({
        product: typeof p.product === "string" ? p.product : p.product.id,
        prices: [p.id],
      })),
    },
  };
  const profile = {
    headline: "Manage your AdMultiply plan",
    privacy_policy_url: `${SITE}/privacy`,
    terms_of_service_url: `${SITE}/terms`,
  };

  const list = await stripe.billingPortal.configurations.list({ active: true, limit: 20 });
  const mine = list.data.find((c) => c.metadata?.app === "admultiply");
  if (mine) {
    await stripe.billingPortal.configurations.update(mine.id, {
      features,
      business_profile: profile,
    });
    console.log("  billing portal: updated");
    return;
  }
  await stripe.billingPortal.configurations.create({
    features,
    business_profile: profile,
    default_return_url: `${SITE}/dashboard/billing`,
    metadata: { app: "admultiply" },
  });
  console.log("  billing portal: created");
}

async function ensureWebhook(url) {
  const all = await stripe.webhookEndpoints.list({ limit: 100 });
  const existing = all.data.find((w) => w.url === url && w.status === "enabled");
  if (existing) {
    const missing = EVENTS.filter((e) => !existing.enabled_events.includes(e));
    if (missing.length && !existing.enabled_events.includes("*")) {
      await stripe.webhookEndpoints.update(existing.id, { enabled_events: EVENTS });
      console.log("  webhook: already there, events brought up to date");
    } else {
      console.log("  webhook: already there");
    }
    console.log(
      "  Its signing secret cannot be read back from Stripe. If STRIPE_WEBHOOK_SECRET\n" +
        "  has been lost, delete the endpoint in the Stripe dashboard and run this again."
    );
    return;
  }

  const made = await stripe.webhookEndpoints.create({
    url,
    enabled_events: EVENTS,
    description: "AdMultiply: switches plans on when a payment arrives",
  });

  // Written to a file that git ignores, and not to the screen.
  const name = live ? "STRIPE_WEBHOOK_SECRET_LIVE" : "STRIPE_WEBHOOK_SECRET";
  appendFileSync(resolve(root, ".env.local"), `\n${name}=${made.secret}\n`);
  console.log(`  webhook: created. Signing secret saved to .env.local as ${name}`);
}

console.log(`Stripe ${live ? "LIVE" : "test"} mode`);
console.log("Plans:");
const prices = [];
for (const plan of PLANS) prices.push(await ensurePrice(plan));

console.log("Portal:");
await ensurePortal(prices);

const at = process.argv.indexOf("--webhook");
if (at !== -1 && process.argv[at + 1]) {
  console.log("Webhook:");
  await ensureWebhook(process.argv[at + 1]);
}

console.log("Done.");
