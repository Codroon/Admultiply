import { NextResponse } from "next/server";
import { currentAccount } from "@/lib/supabase/account";

/* The account's own endpoint: who is signed in, on which plan, with how many
 * tokens. It reports. It does not change anything.
 *
 * It used to. Spending a token, returning one and switching plan were all
 * requests the browser made here, which meant all three were things a
 * customer could do to their own account whenever they liked. Tokens are now
 * taken and returned by the pipeline as a job starts or fails, and a plan is
 * set by the Stripe webhook when a payment arrives. Neither has a route a
 * browser can call.
 */

export async function GET() {
  const account = await currentAccount();
  if (!account) return NextResponse.json({ ok: false }, { status: 401 });
  return NextResponse.json(
    { ok: true, account },
    { headers: { "Cache-Control": "no-store" } }
  );
}
