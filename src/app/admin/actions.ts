"use server";

import { refresh } from "next/cache";
import { currentAccount } from "@/lib/supabase/account";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isStatus, statusLabel } from "@/lib/feedback";

/* What staff can change from the admin.
 *
 * Every action checks, on the server, that the person calling it is an admin.
 * A server action is a public endpoint like any other, so the check on the
 * admin layout is not enough on its own. Each one is recorded in
 * public.admin_actions with who did it, and token changes also land in the
 * token history, by the database's own trigger.
 *
 * They answer with a sentence for the toast, never throw, and refresh the
 * page so the numbers on screen are the database's.
 */

type Result = { ok: boolean; message: string };

async function staff() {
  const account = await currentAccount();
  const db = supabaseAdmin();
  if (!account || account.role !== "admin" || !db) return null;
  return { account, db };
}

const denied: Result = { ok: false, message: "Only staff can do that." };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/* Arguments arrive from the browser, so their types are a hope, not a fact. */
const text = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const jobId = (v: unknown) => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);

export async function adjustTokens(userId: string, delta: number, note: string): Promise<Result> {
  const who = await staff();
  if (!who) return denied;
  if (typeof userId !== "string" || !uuid.test(userId)) return { ok: false, message: "That account does not exist." };
  const change = Math.trunc(Number(delta));
  if (!change || Math.abs(change) > 500) {
    return { ok: false, message: "Give a number between -500 and 500." };
  }
  const { data, error } = await who.db.rpc("admin_adjust_tokens", {
    p_user: userId,
    p_delta: change,
    p_actor: who.account.id,
    p_note: text(note) || "Manual adjustment",
  });
  if (error) {
    console.error("[admin] adjust tokens failed:", error.message);
    return { ok: false, message: "The balance did not change. Try again." };
  }
  refresh();
  return {
    ok: true,
    message: `${change > 0 ? "Added" : "Removed"} ${Math.abs(change)} token${Math.abs(change) === 1 ? "" : "s"}. Balance is now ${data}.`,
  };
}

export async function refundJob(id: string, note: string): Promise<Result> {
  const who = await staff();
  if (!who) return denied;
  if (!jobId(id)) return { ok: false, message: "That job does not exist." };
  const { data, error } = await who.db.rpc("admin_refund_job", {
    p_job: id,
    p_actor: who.account.id,
    p_note: text(note),
  });
  if (error) {
    console.error("[admin] refund failed:", error.message);
    return { ok: false, message: "No token was returned. Try again." };
  }
  refresh();
  return data === null
    ? { ok: false, message: "This job's token has already been returned." }
    : { ok: true, message: `Token returned. Their balance is now ${data}.` };
}

export async function retryJob(id: string): Promise<Result> {
  const who = await staff();
  if (!who) return denied;
  if (!jobId(id)) return { ok: false, message: "That job does not exist." };
  const { data, error } = await who.db.rpc("admin_retry_job", {
    p_job: id,
    p_actor: who.account.id,
  });
  if (error) {
    console.error("[admin] retry failed:", error.message);
    return { ok: false, message: "The job was not requeued. Try again." };
  }
  refresh();
  return data
    ? { ok: true, message: "Back in the line. The pipeline picks it up within seconds, at our cost." }
    : { ok: false, message: "Only a failed job whose upload is in storage can be run again." };
}

/* Suspending is a ban in Supabase Auth: the account cannot sign in, and its
   session cannot be renewed, so it ends within the hour at the latest. Its
   data is left exactly as it is, and reactivating lifts the ban. */
export async function setSuspended(userId: string, suspended: boolean): Promise<Result> {
  const who = await staff();
  if (!who) return denied;
  if (typeof userId !== "string" || !uuid.test(userId)) return { ok: false, message: "That account does not exist." };
  if (userId === who.account.id) return { ok: false, message: "You cannot suspend your own account." };

  const { error } = await who.db.auth.admin.updateUserById(userId, {
    ban_duration: suspended ? "876000h" : "none",
  });
  if (error) {
    console.error("[admin] suspend failed:", error.message);
    return { ok: false, message: "Nothing changed. Try again." };
  }
  await who.db.from("admin_actions").insert({
    actor: who.account.id,
    action: suspended ? "suspend" : "reactivate",
    target_user: userId,
  });
  refresh();
  return {
    ok: true,
    message: suspended ? "Account suspended. They cannot sign in." : "Account reactivated.",
  };
}

/* Product feedback. A status is what a customer sees next to their post
   (Planned, In progress, Done, Not planned). Hiding takes a post off the
   customers' list without deleting what was written, and can be undone. */
export async function setFeedbackStatus(postId: string, status: string): Promise<Result> {
  const who = await staff();
  if (!who) return denied;
  if (typeof postId !== "string" || !uuid.test(postId)) return { ok: false, message: "That post does not exist." };
  if (!isStatus(status)) return { ok: false, message: "That is not a status." };

  const { data, error } = await who.db
    .from("feedback_posts")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", postId)
    .select("user_id")
    .maybeSingle();
  if (error || !data) {
    if (error) console.error("[admin] feedback status failed:", error.message);
    return { ok: false, message: "Nothing changed. Try again." };
  }
  await who.db.from("admin_actions").insert({
    actor: who.account.id,
    action: "feedback_status",
    target_user: data.user_id,
    detail: { post: postId, status },
  });
  refresh();
  return { ok: true, message: `Marked as ${statusLabel(status).toLowerCase()}.` };
}

export async function setFeedbackHidden(postId: string, hidden: boolean): Promise<Result> {
  const who = await staff();
  if (!who) return denied;
  if (typeof postId !== "string" || !uuid.test(postId)) return { ok: false, message: "That post does not exist." };

  const { data, error } = await who.db
    .from("feedback_posts")
    .update({ hidden: Boolean(hidden), updated_at: new Date().toISOString() })
    .eq("id", postId)
    .select("user_id")
    .maybeSingle();
  if (error || !data) {
    if (error) console.error("[admin] feedback hide failed:", error.message);
    return { ok: false, message: "Nothing changed. Try again." };
  }
  await who.db.from("admin_actions").insert({
    actor: who.account.id,
    action: hidden ? "feedback_hide" : "feedback_show",
    target_user: data.user_id,
    detail: { post: postId },
  });
  refresh();
  return {
    ok: true,
    message: hidden ? "Hidden. Customers no longer see it." : "Back on the list.",
  };
}
