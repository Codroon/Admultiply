import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { portalConfiguration, stripe } from "@/lib/billing";

/* Managing a subscription.
 *
 * Sends the customer to Stripe's own billing portal: change the card, see
 * and download invoices, cancel. All of that is Stripe's page rather than
 * ours on purpose. It is correct in every country it is used in, it is where
 * card details belong, and whatever a customer does there reaches this
 * product the same way a payment does, through the webhook.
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
  if (!auth.user) return sorry("Please sign in again.", 401);

  const { data: profile } = await admin
    .from("profiles")
    .select("stripe_customer_id")
    .eq("id", auth.user.id)
    .maybeSingle();

  const customer = profile?.stripe_customer_id as string | null | undefined;
  if (!customer) return sorry("There is no subscription on this account yet.", 409);

  try {
    const session = await api.billingPortal.sessions.create({
      customer,
      configuration: await portalConfiguration(api),
      return_url: `${request.nextUrl.origin}/dashboard/settings/subscription`,
    });
    return NextResponse.json({ ok: true, url: session.url });
  } catch (e) {
    console.error("[billing] portal failed:", e instanceof Error ? e.message : e);
    return sorry("We could not reach our payment provider. Please try again.", 502);
  }
}
