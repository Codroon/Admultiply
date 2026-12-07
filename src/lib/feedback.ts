/* Product feedback: the words and limits the form, the routes and the admin
   all have to agree on. The database holds the same lists as checks, see
   supabase/migrations/0005_feedback.sql, so change the two together. */

export type FeedbackCategory = "feature" | "bug";

export const CATEGORIES: { value: FeedbackCategory; label: string }[] = [
  { value: "feature", label: "Feature" },
  { value: "bug", label: "Bug fix" },
];

export const isCategory = (v: unknown): v is FeedbackCategory =>
  v === "feature" || v === "bug";

export const categoryLabel = (c: string) =>
  CATEGORIES.find((x) => x.value === c)?.label ?? "Feature";

export type FeedbackStatus = "open" | "planned" | "in_progress" | "done" | "declined";

export const STATUSES: { value: FeedbackStatus; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In progress" },
  { value: "done", label: "Done" },
  { value: "declined", label: "Not planned" },
];

export const isStatus = (v: unknown): v is FeedbackStatus =>
  STATUSES.some((s) => s.value === v);

export const statusLabel = (s: string) =>
  STATUSES.find((x) => x.value === s)?.label ?? "Open";

export const TITLE_MIN = 4;
export const TITLE_MAX = 120;
export const DETAILS_MAX = 4000;

/* One file per post. The bucket enforces the same size and the same kinds. */
export const FILE_MAX_BYTES = 5 * 1024 * 1024;
export const FILE_TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};
export const FILE_ACCEPT = Object.keys(FILE_TYPES).join(",");
export const FILE_RULE = "PNG, JPG, WebP, GIF or PDF, up to 5 MB";

/* A post as a customer sees it. It says whether it is theirs and whether
   they voted, and never who else wrote it. */
export type FeedbackPost = {
  id: string;
  title: string;
  details: string;
  category: FeedbackCategory;
  status: FeedbackStatus;
  votes: number;
  /** ISO date. */
  createdAt: string;
  mine: boolean;
  voted: boolean;
  /** The file's name, on the customer's own posts only. */
  attachment: string | null;
};
