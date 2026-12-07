/* ---------------------------------------------------------------------------
   What the admin pages are given.

   Every field comes from a real source, read on the server for each page
   load (src/lib/admin-data.ts):

     accounts       auth.users and public.profiles in Supabase
     jobs           public.jobs, as the pipeline writes them, including the
                    cost of each AI call and the seconds each stage took
     token history  public.token_events, written by a trigger on every change
                    to a balance (supabase/migrations/0004_admin.sql)
     staff record   public.admin_actions
     feedback       public.feedback_posts, what customers asked for and how
                    many voted for each (supabase/migrations/0005_feedback.sql)
     billing        Stripe itself: subscriptions, invoices, the mode
     health         a live check of each service at the moment of loading

   Times are milliseconds since 1970, so they cross from server to browser as
   plain numbers.
--------------------------------------------------------------------------- */

import type { FeedbackCategory, FeedbackStatus } from "./feedback";
import type { PlanId } from "./plans";

/* -------------------------------------------------------------------------- */
/* Accounts                                                                   */
/* -------------------------------------------------------------------------- */

export type UserStatus = "active" | "suspended";
export type UserRole = "user" | "admin";

export type AdminUser = {
  id: string;
  email: string;
  name: string;
  plan: PlanId;
  role: UserRole;
  /** Suspended means banned from signing in, in Supabase Auth. */
  status: UserStatus;
  /** "email" or "google". */
  provider: string;
  createdAt: number;
  /** Last sign in. Null for an account that has never signed in. */
  lastActiveAt: number | null;
  tokens: number;
  monthlyTokens: number;
  /** Next free monthly refill, for accounts without a subscription. */
  tokensRenewAt: number | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  subscriptionStatus: string | null;
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean;
};

/* -------------------------------------------------------------------------- */
/* Jobs                                                                       */
/* -------------------------------------------------------------------------- */

/** The stages the pipeline reports, in the order it goes through them. */
export type JobStage =
  | "uploading"
  | "queued"
  | "probing"
  | "analyzing"
  | "transcribing"
  | "understanding"
  | "planning"
  | "rendering"
  | "ready"
  | "failed";

export const PIPELINE_STAGES: JobStage[] = [
  "probing",
  "analyzing",
  "transcribing",
  "understanding",
  "planning",
  "rendering",
];

export const STAGE_LABEL: Record<JobStage, string> = {
  uploading: "Uploading",
  queued: "Queued",
  probing: "Reading",
  analyzing: "Watching",
  transcribing: "Transcribing",
  understanding: "Understanding",
  planning: "Planning",
  rendering: "Rendering",
  ready: "Ready",
  failed: "Failed",
};

export const isFinished = (stage: JobStage) => stage === "ready" || stage === "failed";

export type StageEvent = {
  stage: JobStage;
  durationMs: number;
};

export type AdminVariation = {
  slot: number;
  strategy: string;
  title: string | null;
  status: string;
  /** How many versions exist: 1, plus one for each re-cut. */
  versions: number;
  durationS: number | null;
};

export type ApiProvider = "twelvelabs" | "openai_whisper" | "openai_brief" | "openai_plan";

export const PROVIDER_LABEL: Record<ApiProvider, string> = {
  twelvelabs: "TwelveLabs, watching",
  openai_whisper: "OpenAI, transcription",
  openai_brief: "OpenAI, understanding",
  openai_plan: "OpenAI, planning",
};

export type ApiUsage = {
  provider: ApiProvider;
  costCents: number;
  /** Answered from the pipeline's cache, so it cost nothing this time. */
  cached: boolean;
};

export type AdminJob = {
  id: string;
  userId: string;
  fileName: string;
  /** Length of the uploaded video. */
  durationS: number | null;
  category: string | null;
  product: string | null;
  stage: JobStage;
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
  /** The sentence the customer was shown, when it failed. */
  error: string | null;
  /** What the stage is doing right now, "2 of 3" while rendering. */
  detail: string | null;
  /** Times a worker has picked it up. More than one means a retry. */
  attempts: number;
  tokenRefunded: boolean;
  captions: boolean;
  /** Can be run again: it failed and its upload is in storage. */
  retryable: boolean;
  /** What the AI calls cost, in cents. Zero until the job finishes. */
  costCents: number;
  apiUsage: ApiUsage[];
  stages: StageEvent[];
  /** Start to finish, seconds, as the pipeline measured it. */
  wallClockS: number | null;
  variations: AdminVariation[];
  warnings: string[];
};

/* -------------------------------------------------------------------------- */
/* Token history                                                              */
/* -------------------------------------------------------------------------- */

export type LedgerReason =
  | "opening_balance"
  | "signup"
  | "monthly_grant"
  | "job_reserve"
  | "job_refund"
  | "plan_change"
  | "admin_adjust";

export const LEDGER_LABEL: Record<LedgerReason, string> = {
  opening_balance: "Balance when history began",
  signup: "Signed up",
  monthly_grant: "Monthly refill",
  job_reserve: "Upload",
  job_refund: "Returned",
  plan_change: "Plan changed",
  admin_adjust: "Staff adjustment",
};

export type LedgerEntry = {
  id: number;
  userId: string;
  /** Positive is given, negative is spent or taken. */
  delta: number;
  /** The balance straight after this change. */
  balance: number;
  reason: LedgerReason;
  jobId: string | null;
  /** The staff member, for changes made from the admin. */
  actorId: string | null;
  note: string | null;
  createdAt: number;
};

/* -------------------------------------------------------------------------- */
/* Staff record                                                               */
/* -------------------------------------------------------------------------- */

export type AdminAction = {
  id: number;
  actorId: string;
  action: string;
  targetUser: string | null;
  targetJob: string | null;
  detail: Record<string, unknown>;
  createdAt: number;
};

export const ACTION_LABEL: Record<string, string> = {
  adjust_tokens: "Adjusted tokens",
  refund_job: "Returned a token",
  retry_job: "Retried a job",
  suspend: "Suspended an account",
  reactivate: "Reactivated an account",
  feedback_status: "Changed a feedback post's status",
  feedback_hide: "Hid a feedback post",
  feedback_show: "Put a feedback post back",
};

/* -------------------------------------------------------------------------- */
/* Billing, from Stripe                                                       */
/* -------------------------------------------------------------------------- */

export type BillingSubscription = {
  id: string;
  customerId: string;
  email: string;
  userId: string | null;
  plan: PlanId | null;
  status: string;
  /** What the plan's price is, before any tax, in cents. */
  amountCents: number;
  currency: string;
  currentPeriodEnd: number | null;
  cancelAtPeriodEnd: boolean;
  createdAt: number;
};

export type BillingInvoice = {
  id: string;
  email: string;
  status: string;
  /** What was charged, tax included, in cents. */
  totalCents: number;
  taxCents: number;
  currency: string;
  createdAt: number;
  url: string | null;
  reason: string | null;
};

/** An account whose plan in the database does not match what Stripe says. */
export type BillingMismatch = {
  userId: string;
  email: string;
  databasePlan: string;
  stripePlan: string | null;
  detail: string;
};

export type BillingSnapshot = {
  /** off: no Stripe key on the website. */
  mode: "live" | "test" | "off";
  error: string | null;
  subscriptions: BillingSubscription[];
  invoices: BillingInvoice[];
  mismatches: BillingMismatch[];
  /** Monthly recurring revenue from active subscriptions, before tax. */
  mrrCents: number;
  currency: string;
};

/* -------------------------------------------------------------------------- */
/* Health                                                                     */
/* -------------------------------------------------------------------------- */

/** unknown: could not be checked, because what checks it did not answer. */
export type ServiceStatus = "operational" | "degraded" | "down" | "unknown";

export type ServiceHealth = {
  key: string;
  name: string;
  description: string;
  status: ServiceStatus;
  latencyMs: number | null;
  detail: string;
};

export type QueueHealth = {
  /** Waiting for a worker. */
  depth: number;
  /** Being worked on right now. */
  processing: number;
  /** How many the pipeline works on at once, or null if it did not answer. */
  slots: number | null;
  /** Seconds the oldest waiting job has waited. */
  oldestWaitS: number;
};

/* -------------------------------------------------------------------------- */
/* Waitlist                                                                   */
/* -------------------------------------------------------------------------- */

export type WaitlistEntry = {
  id: string;
  email: string;
  company: string | null;
  role: string | null;
  spend: string | null;
  channel: string | null;
  /** Every platform they ticked. */
  platforms: string[];
  /** Their biggest challenge, as they picked it. */
  challenge: string | null;
  /** Asked for early access. Null if they did not answer. */
  beta: boolean | null;
  createdAt: number;
  /** Finished the survey, rather than leaving only an email. */
  surveyed: boolean;
};

/* -------------------------------------------------------------------------- */
/* Product feedback                                                           */
/* -------------------------------------------------------------------------- */

export type FeedbackEntry = {
  id: string;
  userId: string;
  title: string;
  details: string;
  category: FeedbackCategory;
  status: FeedbackStatus;
  /** How many customers voted for it, the author included. */
  votes: number;
  /** Taken off the customers' list by staff. */
  hidden: boolean;
  /** The attached file's name, or null. */
  attachment: string | null;
  createdAt: number;
};

/* -------------------------------------------------------------------------- */
/* Everything one page load gets                                              */
/* -------------------------------------------------------------------------- */

export type AdminSnapshot = {
  /** When this was read. Every "ago" on the page is measured from it. */
  now: number;
  admin: { id: string; name: string; email: string };
  users: AdminUser[];
  jobs: AdminJob[];
  ledger: LedgerEntry[];
  actions: AdminAction[];
  waitlist: WaitlistEntry[];
  feedback: FeedbackEntry[];
  services: ServiceHealth[];
  queue: QueueHealth;
  billing: BillingSnapshot;
  /** Parts that could not be read, said plainly at the top of the page. */
  problems: string[];
};
