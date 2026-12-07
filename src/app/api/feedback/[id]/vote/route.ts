import { NextResponse, type NextRequest } from "next/server";
import { UUID, asker, sorry } from "@/lib/feedback-server";

/* Voting for a post, or taking the vote back.
 *
 * The browser says which it wants, on or off, not "flip it", so a tap sent
 * twice lands in the same place. One vote per customer per post is the
 * table's own rule, and the count on the post is kept by the database as
 * votes come and go.
 */

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const who = await asker();
  if (who instanceof NextResponse) return who;
  const { user, db } = who;

  const { id } = await params;
  if (!UUID.test(id)) return sorry("That post does not exist.", 404);
  const body = await request.json().catch(() => null);
  const on = body?.on === true;

  const post = await db
    .from("feedback_posts")
    .select("id")
    .eq("id", id)
    .eq("hidden", false)
    .maybeSingle();
  if (post.error) {
    console.error("[feedback] vote lookup failed:", post.error.message);
    return sorry("Your vote was not saved. Please try again.", 500);
  }
  if (!post.data) return sorry("That post does not exist.", 404);

  const votes = db.from("feedback_votes");
  const change = on
    ? await votes.upsert(
        { post_id: id, user_id: user.id },
        { onConflict: "post_id,user_id", ignoreDuplicates: true }
      )
    : await votes.delete().eq("post_id", id).eq("user_id", user.id);
  if (change.error) {
    console.error("[feedback] vote failed:", change.error.message);
    return sorry("Your vote was not saved. Please try again.", 500);
  }

  const now = await db.from("feedback_posts").select("votes").eq("id", id).maybeSingle();
  return NextResponse.json(
    { ok: true, voted: on, votes: (now.data?.votes as number | undefined) ?? null },
    { headers: { "Cache-Control": "no-store" } }
  );
}
