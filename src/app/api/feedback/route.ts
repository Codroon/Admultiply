import { NextResponse, type NextRequest } from "next/server";
import {
  DETAILS_MAX,
  FILE_TYPES,
  TITLE_MAX,
  TITLE_MIN,
  isCategory,
} from "@/lib/feedback";
import {
  BUCKET,
  POST_COLUMNS,
  UUID,
  asker,
  sorry,
  toPost,
  type PostRow,
} from "@/lib/feedback-server";

/* Product feedback: the list every signed in customer sees, and adding to it.
 *
 * GET answers with the posts that are on show, most voted first, each marked
 * with whether it is the asker's own and whether they voted for it. Nothing
 * says who else wrote a post.
 *
 * POST adds one. The author's own vote is cast with it, so a new post starts
 * at one and "how many want this" always counts the person who asked.
 */

const LIST_LIMIT = 300;
/* Enough for anyone with a lot to say, and a ceiling on anyone filling the
   list for the sake of it. */
const POSTS_PER_DAY = 5;

const headers = { "Cache-Control": "no-store" };

export async function GET() {
  const who = await asker();
  if (who instanceof NextResponse) return who;
  const { user, db } = who;

  const [posts, votes] = await Promise.all([
    db
      .from("feedback_posts")
      .select(POST_COLUMNS)
      .eq("hidden", false)
      .order("votes", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(LIST_LIMIT),
    db.from("feedback_votes").select("post_id").eq("user_id", user.id),
  ]);
  if (posts.error || votes.error) {
    console.error("[feedback] list failed:", posts.error?.message ?? votes.error?.message);
    return sorry("We could not load the feedback. Please try again.", 500);
  }

  const voted = new Set((votes.data ?? []).map((v) => v.post_id as string));
  return NextResponse.json(
    {
      ok: true,
      posts: ((posts.data ?? []) as unknown as PostRow[]).map((p) =>
        toPost(p, user.id, voted.has(p.id))
      ),
    },
    { headers }
  );
}

/* Anything typed arrives from a browser, so its type is a hope, not a fact.
   Control characters go, apart from the line breaks in the details. */
const line = (v: unknown) =>
  typeof v === "string" ? v.replace(/\p{Cc}+/gu, " ").replace(/\s+/g, " ").trim() : "";
const prose = (v: unknown) =>
  typeof v === "string"
    ? v
        .replace(/\r\n?/g, "\n")
        .replace(/[^\P{Cc}\n]+/gu, "")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
    : "";

export async function POST(request: NextRequest) {
  const who = await asker();
  if (who instanceof NextResponse) return who;
  const { user, db } = who;

  const body = await request.json().catch(() => null);
  const title = line(body?.title);
  const details = prose(body?.details);
  const category = body?.category;

  if (title.length < TITLE_MIN) return sorry("Give your post a short title.", 400);
  if (title.length > TITLE_MAX) return sorry(`Keep the title under ${TITLE_MAX} characters.`, 400);
  if (details.length > DETAILS_MAX) {
    return sorry(`Keep the details under ${DETAILS_MAX} characters.`, 400);
  }
  if (!isCategory(category)) return sorry("Choose Feature or Bug fix.", 400);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recent = await db
    .from("feedback_posts")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .gte("created_at", since);
  if (recent.error) {
    console.error("[feedback] count failed:", recent.error.message);
    return sorry("Your post was not saved. Please try again.", 500);
  }
  if ((recent.count ?? 0) >= POSTS_PER_DAY) {
    return sorry("That is five posts today. Please add more tomorrow.", 429);
  }

  /* The file, if there is one, is already in storage: the browser sent it
     straight there with a one time link from /api/feedback/upload. All that
     arrives here is where it was put, which is only believed if it is in
     this customer's own folder and really there. */
  let attachmentKey: string | null = null;
  let attachmentName: string | null = null;
  if (body?.attachment) {
    const path = typeof body.attachment.path === "string" ? body.attachment.path : "";
    const [folder, file, ...rest] = path.split("/");
    const [id, ext] = (file ?? "").split(".");
    const known = Object.values(FILE_TYPES).includes(ext ?? "");
    if (folder !== user.id || rest.length || !UUID.test(id ?? "") || !known) {
      return sorry("That file could not be attached. Please try again.", 400);
    }
    const found = await db.storage.from(BUCKET).list(user.id, { search: file, limit: 1 });
    if (found.error || !found.data?.some((f) => f.name === file)) {
      return sorry("That file did not finish uploading. Please attach it again.", 400);
    }
    attachmentKey = path;
    attachmentName = line(body.attachment.name).slice(0, 120) || file;
  }

  const made = await db
    .from("feedback_posts")
    .insert({
      user_id: user.id,
      title,
      details,
      category,
      attachment_key: attachmentKey,
      attachment_name: attachmentName,
    })
    .select(POST_COLUMNS)
    .single();
  if (made.error || !made.data) {
    console.error("[feedback] insert failed:", made.error?.message);
    return sorry("Your post was not saved. Please try again.", 500);
  }
  const row = made.data as unknown as PostRow;

  const vote = await db.from("feedback_votes").insert({ post_id: row.id, user_id: user.id });
  if (vote.error) console.error("[feedback] first vote failed:", vote.error.message);
  const voted = !vote.error;

  return NextResponse.json(
    { ok: true, post: toPost({ ...row, votes: voted ? 1 : 0 }, user.id, voted) },
    { headers }
  );
}
