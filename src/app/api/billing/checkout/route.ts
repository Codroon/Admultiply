import { NextResponse, after, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  FORM_LOOK,
  KEEPS_PLAN,
  isPaidPlan,
  portalConfiguration,
  priceForPlan,
  publicKey,
  stripe,
} from "@/lib/billing";

/* Starting a payment.
 *
 * Answers with what our own payment page needs to show Stripe's form, or with
 * an address on Stripe to send the customer to. Nothing about the account
 * changes here: the plan is switched on by the webhook, when
 * Stripe says the money arrived, and not by anyone getting as far as this
 * route or coming back from the page it points to.
 *
 * Two cases. Someone without a subscription starts one, on our page or, when
 * that cannot be shown, on Stripe's. Someone who already has one must not start a second, so they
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

  // Where Stripe sends them back to. Taken from the request so a preview
  // build returns to itself rather than to production.
  const origin = request.nextUrl.origin;
  const back = `${origin}/dashboard/settings/subscription`;
  // With the plan, so the page they return to knows what to look out for.
  const done = `${back}?checkout=success&plan=${plan}`;

  try {
    // Neither needs the other, and each is a trip of its own.
    const [{ data: profile, error: profileError }, price] = await Promise.all([
      admin
        .from("profiles")
        .select("email, full_name, stripe_customer_id, stripe_subscription_id")
        .eq("id", user.id)
        .maybeSingle(),
      priceForPlan(api, plan),
    ]);
    if (profileError || !profile) {
      console.error("[billing] could not read profile:", profileError?.message);
      return sorry("We could not load your account. Please try again.", 500);
    }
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
              redirect: { return_url: done },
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

    const order: Stripe.Checkout.SessionCreateParams = {
      mode: "subscription",
      customer,
      // Stripe is the seller: it works out VAT and sales tax, collects it and
      // pays it over. On by default in the account, and said here as well so
      // a changed setting cannot quietly make tax our problem.
      managed_payments: { enabled: true },
      // Both of these carry the account's id to the webhook. The one on the
      // subscription is the one that matters after today: every later event
      // about this subscription arrives with it attached.
      client_reference_id: user.id,
      subscription_data: { metadata: { user_id: user.id, plan } },
      metadata: { user_id: user.id, plan },
      line_items: [{ price: price.id, quantity: 1 }],
      allow_promotion_codes: true,
    };

    /* Two payment pages open in two tabs would be two subscriptions, so the
       ones from before are closed. Listed now, closed once this one has been
       answered with, so nobody waits for it. One that has been paid is not
       open any more: this can only close ones nobody has paid. */
    const earlier = api.checkout.sessions
      .list({ customer, status: "open", limit: 10 })
      .catch(() => null);
    const inside = body?.inside === true && publicKey() !== null;
    const session = await api.checkout.sessions.create({
      ...order,
      ...(inside
        ? { ui_mode: "embedded_page", return_url: done, branding_settings: FORM_LOOK }
        : { success_url: done, cancel_url: `${back}?checkout=cancelled` }),
    });
    after(async () => {
      const old = ((await earlier)?.data ?? []).filter((s) => s.id !== session.id);
      await Promise.all(old.map((s) => api.checkout.sessions.expire(s.id).catch(() => null)));
    });

    const answer = inside ? { clientSecret: session.client_secret } : { url: session.url };
    if (!Object.values(answer)[0]) {
      return sorry("We could not start checkout. Please try again.", 502);
    }
    return NextResponse.json({ ok: true, ...answer });
  } catch (e) {
    console.error("[billing] checkout failed:", e instanceof Error ? e.message : e);
    return sorry("We could not reach our payment provider. Please try again.", 502);
  }
}
