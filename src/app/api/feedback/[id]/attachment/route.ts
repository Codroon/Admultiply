import { NextResponse, type NextRequest } from "next/server";
import { BUCKET, UUID, asker, sorry } from "@/lib/feedback-server";

/* Opening the file attached to a post.
 *
 * Two people may: whoever attached it, and staff. A screenshot of a bug can
 * show an account's details, so it is not handed to every customer who can
 * read the post. Anyone else gets the same answer as for a post that does
 * not exist.
 *
 * The file has no public address. This makes a link to it that works for a
 * minute and sends the browser there.
 */

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const who = await asker();
  if (who instanceof NextResponse) return who;
  const { user, db } = who;

  const { id } = await params;
  if (!UUID.test(id)) return sorry("That file does not exist.", 404);

  const post = await db
    .from("feedback_posts")
    .select("user_id, attachment_key")
    .eq("id", id)
    .maybeSingle();
  if (post.error) {
    console.error("[feedback] attachment lookup failed:", post.error.message);
    return sorry("We could not open that file. Please try again.", 500);
  }
  const key = post.data?.attachment_key as string | null | undefined;
  if (!post.data || !key) return sorry("That file does not exist.", 404);

  if (post.data.user_id !== user.id) {
    const profile = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (profile.data?.role !== "admin") return sorry("That file does not exist.", 404);
  }

  const link = await db.storage.from(BUCKET).createSignedUrl(key, 60);
  if (link.error || !link.data?.signedUrl) {
    console.error("[feedback] attachment link failed:", link.error?.message);
    return sorry("We could not open that file. Please try again.", 500);
  }
  return NextResponse.redirect(link.data.signedUrl, { status: 302 });
}
