import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { FILE_MAX_BYTES, FILE_RULE, FILE_TYPES } from "@/lib/feedback";
import { BUCKET, asker, sorry } from "@/lib/feedback-server";

/* A place to put one file, for a feedback post that is about to be made.
 *
 * The file does not pass through this server. This answers with a link that
 * lets the browser send it straight to storage, once, to a path chosen here:
 * the customer's own folder and a name nobody can guess. The post is then
 * made with that path (see ../route.ts), which checks it again.
 *
 * What is asked for here (the kind of file and its size) is a courtesy. The
 * bucket enforces both for itself, so a browser that lies about them is
 * refused by storage when the file arrives.
 */

/* Files one account may have in its folder. Far more than the posts it could
   have made, and a stop on using the link as free storage. */
const FILES_PER_ACCOUNT = 60;

export async function POST(request: NextRequest) {
  const who = await asker();
  if (who instanceof NextResponse) return who;
  const { user, db } = who;

  const body = await request.json().catch(() => null);
  const ext = FILE_TYPES[String(body?.type ?? "")];
  const size = Number(body?.size);
  if (!ext) return sorry(`That kind of file cannot be attached. Use ${FILE_RULE}.`, 400);
  if (!Number.isFinite(size) || size <= 0 || size > FILE_MAX_BYTES) {
    return sorry(`That file is too large. Use ${FILE_RULE}.`, 400);
  }

  const storage = db.storage.from(BUCKET);
  const have = await storage.list(user.id, { limit: FILES_PER_ACCOUNT + 1 });
  if (have.error) {
    console.error("[feedback] storage list failed:", have.error.message);
    return sorry("That file could not be attached. Please try again.", 500);
  }
  if ((have.data?.length ?? 0) >= FILES_PER_ACCOUNT) {
    return sorry("You have attached a lot of files. Please post this one without a file.", 429);
  }

  const path = `${user.id}/${randomUUID()}.${ext}`;
  const made = await storage.createSignedUploadUrl(path);
  if (made.error || !made.data?.token) {
    console.error("[feedback] upload link failed:", made.error?.message);
    return sorry("That file could not be attached. Please try again.", 500);
  }

  return NextResponse.json(
    { ok: true, path, token: made.data.token },
    { headers: { "Cache-Control": "no-store" } }
  );
}
