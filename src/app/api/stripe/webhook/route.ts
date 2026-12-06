import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { ENDED, KEEPS_PLAN, planForPrice, stripe } from "@/lib/billing";

/* Stripe telling us what happened.
 *
 * This is the only thing in the product that changes a plan. A customer is
 * on Free Plus+ because Stripe said, here, that they paid for it, and for no
 * other reason: not because they clicked a button, not because they reached
 * the page that says thank you.
 *
 * Three things make it trustworthy.
 *
 *   The signature. Anyone can POST to this address. Only Stripe can sign the
 *   body with the secret, and an unsigned or altered body is refused before
 *   it is read.
 *
 *   The receipt. Stripe delivers each event at least once and sometimes
 *   more. Every id is written down before it is acted on, so a repeat is
 *   recognised and skipped.
 *
 *   Asking again. Events can arrive out of order, so the subscription inside
 *   an event may already be out of date. What an event carries is treated as
 *   a nudge, and the subscription is fetched from Stripe as it stands now.
 */

export async function POST(request: NextRequest) {
  const api = stripe();
  const admin = supabaseAdmin();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!api || !admin || !secret) {
    return NextResponse.json({ ok: false, error: "not configured" }, { status: 503 });
  }

  // The exact bytes Stripe signed. Parsing first and re-serialising would
  // change them and every signature would fail.
  const payload = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";

  let event: Stripe.Event;
  try {
    event = await api.webhooks.constructEventAsync(payload, signature, secret);
  } catch {
    return NextResponse.json({ ok: false, error: "bad signature" }, { status: 400 });
  }

  const { error: receiptError } = await admin
    .from("stripe_events")
    .insert({ id: event.id, type: event.type });
  if (receiptError) {
    if (receiptError.code === "23505") {
      return NextResponse.json({ ok: true, repeat: true });
    }
    console.error("[stripe] could not record event:", receiptError.message);
    // Anything but a 2xx makes Stripe try again later, which is what we want.
    return NextResponse.json({ ok: false }, { status: 500 });
  }

  try {
    await handle(event, api, admin);
  } catch (e) {
    console.error(
      `[stripe] ${event.type} ${event.id} failed:`,
      e instanceof Error ? e.message : e
    );
    // Tear up the receipt so Stripe's retry is treated as new, not as a
    // repeat of something that never actually happened.
    await admin.from("stripe_events").delete().eq("id", event.id);
    return NextResponse.json({ ok: false }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

async function handle(event: Stripe.Event, api: Stripe, admin: SupabaseClient) {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;
      if (session.mode !== "subscription" || !session.subscription) return;
      const id =
        typeof session.subscription === "string"
          ? session.subscription
          : session.subscription.id;
      await sync(api, admin, id, { user: session.client_reference_id });
      return;
    }

    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      await sync(api, admin, event.data.object.id, {});
      return;
    }

    case "invoice.paid": {
      const invoice = event.data.object;
      // Only the invoice for a new month renews the allowance. The first
      // invoice is the subscription starting, which checkout already covers,
      // and one raised by a plan change must not hand out a fresh month.
      if (invoice.billing_reason !== "subscription_cycle") return;
      const ref = invoice.parent?.subscription_details?.subscription;
      const id = typeof ref === "string" ? ref : ref?.id;
      if (id) await sync(api, admin, id, { cycle: true });
      return;
    }

    default:
      return;
  }
}

/* Make the account match the subscription as Stripe has it now. */
async function sync(
  api: Stripe,
  admin: SupabaseClient,
  subscriptionId: string,
  hint: { user?: string | null; cycle?: boolean }
) {
  const sub = await api.subscriptions.retrieve(subscriptionId);
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;

  let user = sub.metadata?.user_id || hint.user || "";
  if (!user) {
    // A subscription made by hand in the Stripe dashboard carries no id of
    // ours. The customer it belongs to does, if they ever went to checkout.
    const { data } = await admin
      .from("profiles")
      .select("id")
      .eq("stripe_customer_id", customer)
      .maybeSingle();
    user = (data?.id as string | undefined) ?? "";
  }
  if (!user) {
    // Not one of ours. Acknowledge it, or Stripe would retry it for days.
    console.warn(`[stripe] subscription ${sub.id} matches no account`);
    return;
  }

  if (ENDED.has(sub.status)) {
    const { error } = await admin.rpc("end_subscription", {
      p_user: user,
      p_subscription: sub.id,
    });
    if (error) throw new Error(`end_subscription: ${error.message}`);
    return;
  }

  // 'incomplete' is a first payment that has not gone through, and 'paused'
  // is not something we offer. Neither gives anyone a plan.
  if (!KEEPS_PLAN.has(sub.status)) return;

  const item = sub.items.data[0];
  const plan = planForPrice(item?.price);
  if (!item || !plan) {
    throw new Error(`subscription ${sub.id} is on a price that is not one of our plans`);
  }

  const { data: did, error } = await admin.rpc("apply_subscription", {
    p_user: user,
    p_plan: plan,
    p_customer: customer,
    p_subscription: sub.id,
    p_status: sub.status,
    p_period_end: new Date(item.current_period_end * 1000).toISOString(),
    p_cancel_at_period_end: sub.cancel_at_period_end || sub.cancel_at !== null,
    p_cycle: Boolean(hint.cycle),
  });
  if (error) throw new Error(`apply_subscription: ${error.message}`);
  console.info(`[stripe] ${sub.id} -> ${plan} (${did})`);
}
