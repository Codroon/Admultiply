import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  KEEPS_PLAN,
  isPaidPlan,
  portalConfiguration,
  priceForPlan,
  stripe,
} from "@/lib/billing";

/* Starting a payment.
 *
 * Answers with an address on Stripe to send the customer to. Nothing about
 * the account changes here: the plan is switched on by the webhook, when
 * Stripe says the money arrived, and not by anyone getting as far as this
 * route or coming back from the page it points to.
 *
 * Two cases. Someone without a subscription goes to Stripe Checkout and
 * starts one. Someone who already has one must not start a second, so they
 * go to Stripe's own confirmation page for moving the subscription they have
 * to the plan they clicked, which shows what the change costs before they
 * agree to it.
 */

const sorry = (message: string, status: number) =>
  NextResponse.json({ ok: false, error: message }, { status });

export async function POST(request: NextRequest) {
  const api = stripe();
  const admin = supabaseAdmin();
  const supabase = await supabaseServer();
  if (!api || !admin || !supabase) {
    return sorry("Payments are not switched on yet. Please try again soon.", 503);
  }

  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return sorry("Please sign in again.", 401);

  const body = await request.json().catch(() => null);
  const plan = String(body?.plan ?? "");
  if (!isPaidPlan(plan)) return sorry("That plan does not exist.", 400);

  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("email, full_name, stripe_customer_id, stripe_subscription_id")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError || !profile) {
    console.error("[billing] could not read profile:", profileError?.message);
    return sorry("We could not load your account. Please try again.", 500);
  }

  // Where Stripe sends them back to. Taken from the request so a preview
  // build returns to itself rather than to production.
  const origin = request.nextUrl.origin;
  const back = `${origin}/dashboard/settings/subscription`;

  try {
    const price = await priceForPlan(api, plan);
    if (!price) {
      console.error(`[billing] no Stripe price with lookup key for plan ${plan}`);
      return sorry("That plan is not available yet. Please try again soon.", 503);
    }

    // Already subscribed: change the subscription they have.
    if (profile.stripe_subscription_id && profile.stripe_customer_id) {
      const current = await api.subscriptions
        .retrieve(profile.stripe_subscription_id)
        .catch(() => null);
      if (current && KEEPS_PLAN.has(current.status)) {
        const item = current.items.data[0];
        if (item?.price.id === price.id) {
          return sorry("You are already on this plan.", 409);
        }
        const session = await api.billingPortal.sessions.create({
          customer: profile.stripe_customer_id,
          configuration: await portalConfiguration(api),
          return_url: back,
          flow_data: {
            type: "subscription_update_confirm",
            subscription_update_confirm: {
              subscription: current.id,
              items: [{ id: item.id, price: price.id, quantity: 1 }],
            },
            after_completion: {
              type: "redirect",
              redirect: { return_url: `${back}?checkout=success` },
            },
          },
        });
        return NextResponse.json({ ok: true, url: session.url });
      }
    }

    // One Stripe customer per account, made once and remembered, so every
    // invoice a person ever pays sits under the same customer.
    let customer = profile.stripe_customer_id as string | null;
    if (!customer) {
      const created = await api.customers.create({
        email: profile.email ?? user.email ?? undefined,
        name: profile.full_name ?? undefined,
        metadata: { user_id: user.id },
      });
      customer = created.id;
      const { error: saveError } = await admin
        .from("profiles")
        .update({ stripe_customer_id: customer })
        .eq("id", user.id);
      if (saveError) {
        console.error("[billing] could not save customer id:", saveError.message);
        return sorry("We could not start checkout. Please try again.", 500);
      }
    }

    const session = await api.checkout.sessions.create({
      mode: "subscription",
      customer,
      // Both of these carry the account's id to the webhook. The one on the
      // subscription is the one that matters after today: every later event
      // about this subscription arrives with it attached.
      client_reference_id: user.id,
      subscription_data: { metadata: { user_id: user.id, plan } },
      metadata: { user_id: user.id, plan },
      line_items: [{ price: price.id, quantity: 1 }],
      allow_promotion_codes: true,
      success_url: `${back}?checkout=success`,
      cancel_url: `${back}?checkout=cancelled`,
    });

    if (!session.url) return sorry("We could not start checkout. Please try again.", 502);
    return NextResponse.json({ ok: true, url: session.url });
  } catch (e) {
    console.error("[billing] checkout failed:", e instanceof Error ? e.message : e);
    return sorry("We could not reach our payment provider. Please try again.", 502);
  }
}
