import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

/* The signed in customer's own token history, newest first.
 *
 * The history is public.token_events, which no browser role may read: it
 * holds every account's, along with which member of staff made a change and
 * the note they left. So it is read here, on the server, with the service
 * key, for exactly one account: the one that is signed in, taken from the
 * session and never from the request.
 *
 * Only the columns a customer should see leave this route. Who on staff made
 * an adjustment and what they wrote about it stay behind.
 */

const sorry = (message: string, status: number) =>
  NextResponse.json({ ok: false, error: message }, { status });

const LIMIT = 200;

export async function GET() {
  const supabase = await supabaseServer();
  const admin = supabaseAdmin();
  if (!supabase || !admin) return sorry("Token history is not available yet.", 503);

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return sorry("Please sign in again.", 401);

  const { data, error } = await admin
    .from("token_events")
    .select("id, delta, balance, reason, created_at")
    .eq("user_id", auth.user.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(LIMIT);
  if (error) {
    console.error("[tokens] could not read history:", error.message);
    return sorry("We could not load your token history. Please try again.", 500);
  }

  const events = (data ?? []).map((e) => ({
    id: String(e.id),
    delta: e.delta as number,
    balance: e.balance as number,
    reason: e.reason as string,
    date: e.created_at as string,
  }));
  return NextResponse.json(
    { ok: true, events },
    { headers: { "Cache-Control": "no-store" } }
  );
}
