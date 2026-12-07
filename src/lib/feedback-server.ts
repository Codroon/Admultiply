import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";
import type { FeedbackCategory, FeedbackPost, FeedbackStatus } from "@/lib/feedback";

/* What every feedback route starts with. Server only: it hands back the
 * Supabase client that carries the service key.
 *
 * The feedback tables are closed to the browser (see
 * supabase/migrations/0005_feedback.sql). Each route works out who is signed
 * in from the session, here, and then reads and writes with the service key
 * on that person's behalf. Who is asking never comes from the request.
 */

export const BUCKET = "feedback";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const sorry = (message: string, status: number) =>
  NextResponse.json({ ok: false, error: message }, { status });

export async function asker(): Promise<{ user: User; db: SupabaseClient } | NextResponse> {
  const supabase = await supabaseServer();
  const db = supabaseAdmin();
  if (!supabase || !db) return sorry("Product feedback is not available yet.", 503);
  const { data } = await supabase.auth.getUser();
  if (!data.user) return sorry("Please sign in again.", 401);
  return { user: data.user, db };
}

export const POST_COLUMNS =
  "id, user_id, title, details, category, status, votes, attachment_name, created_at";

export type PostRow = {
  id: string;
  user_id: string;
  title: string;
  details: string;
  category: string;
  status: string;
  votes: number;
  attachment_name: string | null;
  created_at: string;
};

/* A row as it leaves the server. The author's id stays behind: all another
   customer learns is whether the post is their own. */
export function toPost(row: PostRow, me: string, voted: boolean): FeedbackPost {
  const mine = row.user_id === me;
  return {
    id: row.id,
    title: row.title,
    details: row.details,
    category: row.category as FeedbackCategory,
    status: row.status as FeedbackStatus,
    votes: row.votes,
    createdAt: row.created_at,
    mine,
    voted,
    attachment: mine ? row.attachment_name : null,
  };
}
