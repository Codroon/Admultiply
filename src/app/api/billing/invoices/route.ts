import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { stripe } from "@/lib/billing";

/* The signed in customer's invoices, newest first.
 *
 * Read from Stripe each time, which is where an invoice lives: nothing about
 * one is copied into our database. The customer is found from the account
 * that is signed in and never from anything the browser sends, so there is
 * no id to change in the request to see somebody else's.
 *
 * Only what the list shows is passed on. The links are Stripe's own pages
 * for that invoice, the same ones its emails carry.
 */

const sorry = (message: string, status: number) =>
  NextResponse.json({ ok: false, error: message }, { status });

const SHOWN = new Set(["paid", "open", "uncollectible", "void"]);

export async function GET() {
  const supabase = await supabaseServer();
  const admin = supabaseAdmin();
  if (!supabase || !admin) return sorry("Invoices are not available yet.", 503);

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return sorry("Please sign in again.", 401);

  const { data: profile, error } = await admin
    .from("profiles")
    .select("stripe_customer_id")
    .eq("id", auth.user.id)
    .maybeSingle();
  if (error) {
    console.error("[invoices] could not read profile:", error.message);
    return sorry("We could not load your invoices. Please try again.", 500);
  }

  const none = NextResponse.json(
    { ok: true, invoices: [] },
    { headers: { "Cache-Control": "no-store" } }
  );
  // Never paid for anything, so there is nothing in Stripe to ask about.
  const customer = profile?.stripe_customer_id as string | null | undefined;
  if (!customer) return none;

  const api = stripe();
  if (!api) return sorry("Invoices are not available yet.", 503);

  try {
    const list = await api.invoices.list({ customer, limit: 36 });
    const invoices = list.data
      // A draft is Stripe still putting an invoice together.
      .filter((i) => SHOWN.has(i.status ?? ""))
      .map((i) => ({
        id: i.id,
        number: i.number ?? null,
        date: new Date(i.created * 1000).toISOString(),
        // In the currency's smallest unit, as Stripe keeps it.
        total: i.total,
        currency: i.currency,
        status: i.status as string,
        url: i.hosted_invoice_url ?? null,
        pdf: i.invoice_pdf ?? null,
      }));
    return NextResponse.json(
      { ok: true, invoices },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (e) {
    console.error("[invoices] stripe failed:", e instanceof Error ? e.message : e);
    return sorry("We could not reach our payment provider. Please try again.", 502);
  }
}
