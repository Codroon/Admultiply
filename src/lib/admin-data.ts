import type Stripe from "stripe";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { planForPrice, stripe, KEEPS_PLAN } from "@/lib/billing";
import { PLANS, getPlan, type PlanId } from "@/lib/plans";
import { isCategory, isStatus } from "@/lib/feedback";
import type {
  AdminAction,
  AdminJob,
  AdminSnapshot,
  AdminUser,
  AdminVariation,
  ApiUsage,
  BillingInvoice,
  BillingMismatch,
  BillingSnapshot,
  BillingSubscription,
  FeedbackEntry,
  JobStage,
  LedgerEntry,
  LedgerReason,
  QueueHealth,
  ServiceHealth,
  StageEvent,
  WaitlistEntry,
} from "@/lib/admin-types";

/* Everything the admin pages show, read on the server for each page load.
 *
 * Server only: it uses the Supabase service key and the Stripe secret key.
 * It is imported by the admin layout, which has already checked that the
 * person asking is staff, and by nothing a browser can reach.
 *
 * Each source is read on its own and a failure in one becomes a sentence in
 * `problems` rather than an error page, so an outage at Stripe still leaves
 * the jobs and accounts readable, and says so.
 *
 * Sizes: the newest 1,000 jobs, 3,000 token events and 200 staff actions.
 * At the launch's scale that is everything; past it, the pages show the
 * recent end and the counts say how far back they reach.
 */

const JOB_LIMIT = 1000;
const LEDGER_LIMIT = 3000;
const ACTION_LIMIT = 200;
const TIMEOUT_MS = 6000;

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : null);
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

function isPlan(id: unknown): id is PlanId {
  return typeof id === "string" && PLANS.some((p) => p.id === id);
}

async function timed<T>(work: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const start = Date.now();
  const value = await work();
  return { value, ms: Date.now() - start };
}

function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${label} did not answer in ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS)
    ),
  ]);
}

/* -------------------------------------------------------------------------- */
/* Accounts                                                                   */
/* -------------------------------------------------------------------------- */

async function allAuthUsers(db: SupabaseClient): Promise<User[]> {
  const users: User[] = [];
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 1000) break;
  }
  return users;
}

type ProfileRow = {
  id: string;
  email: string | null;
  full_name: string | null;
  plan: string;
  tokens: number;
  role: string;
  created_at: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_status: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean | null;
  tokens_renew_at: string | null;
};

function toUser(profile: ProfileRow, auth: User | undefined, now: number): AdminUser {
  const plan = isPlan(profile.plan) ? profile.plan : "free";
  const banned = auth?.banned_until ? new Date(auth.banned_until).getTime() > now : false;
  const meta = (auth?.user_metadata ?? {}) as Record<string, unknown>;
  return {
    id: profile.id,
    email: profile.email ?? auth?.email ?? "",
    name:
      profile.full_name ??
      (typeof meta.full_name === "string" ? meta.full_name : null) ??
      (typeof meta.name === "string" ? meta.name : null) ??
      (profile.email ?? auth?.email ?? "").split("@")[0],
    plan,
    role: profile.role === "admin" ? "admin" : "user",
    status: banned ? "suspended" : "active",
    provider: String(auth?.app_metadata?.provider ?? "email"),
    createdAt: ms(auth?.created_at ?? profile.created_at) ?? now,
    lastActiveAt: ms(auth?.last_sign_in_at),
    tokens: profile.tokens,
    monthlyTokens: getPlan(plan).tokens,
    tokensRenewAt: profile.stripe_subscription_id ? null : ms(profile.tokens_renew_at),
    stripeCustomerId: profile.stripe_customer_id,
    stripeSubscriptionId: profile.stripe_subscription_id,
    subscriptionStatus: profile.subscription_status,
    currentPeriodEnd: ms(profile.current_period_end),
    cancelAtPeriodEnd: Boolean(profile.cancel_at_period_end),
  };
}

/* -------------------------------------------------------------------------- */
/* Jobs                                                                       */
/* -------------------------------------------------------------------------- */

/* Only the parts of a job's state the pages use. The full state carries the
   whole edit plan and storage keys, which the browser has no use for. */
const JOB_COLUMNS = [
  "id",
  "user_id",
  "status",
  "file_name",
  "source_key",
  "options",
  "attempts",
  "token_refunded",
  "created_at",
  "updated_at",
  "finished_at",
  "stage:state->>stage",
  "error:state->>error",
  "detail:state->>detail",
  "category:state->>category",
  "product:state->>product",
  "source_s:state->source_s",
  "warnings:state->warnings",
  "variations:state->variations",
  "cost:state->report->cost",
  "stage_seconds:state->report->stage_seconds",
  "wall_clock_s:state->report->wall_clock_s",
].join(",");

type JobRow = {
  id: string;
  user_id: string;
  status: string;
  file_name: string;
  source_key: string | null;
  options: { captions?: boolean } | null;
  attempts: number;
  token_refunded: boolean;
  created_at: string;
  updated_at: string;
  finished_at: string | null;
  stage: string | null;
  error: string | null;
  detail: string | null;
  category: string | null;
  product: string | null;
  source_s: unknown;
  warnings: unknown;
  variations: unknown;
  cost: Record<string, unknown> | null;
  stage_seconds: Record<string, unknown> | null;
  wall_clock_s: unknown;
};

const STAGES: JobStage[] = [
  "uploading",
  "queued",
  "probing",
  "analyzing",
  "transcribing",
  "understanding",
  "planning",
  "rendering",
  "ready",
  "failed",
];

const isFinishedStage = (s: JobStage) => s === "ready" || s === "failed";

function stageOf(row: JobRow): JobStage {
  if (row.status === "ready") return "ready";
  if (row.status === "failed") return "failed";
  if (row.status === "uploading") return "uploading";
  if (row.status === "queued") return "queued";
  const s = row.stage as JobStage;
  return STAGES.includes(s) && s !== "ready" && s !== "failed" ? s : "probing";
}

function usageOf(cost: Record<string, unknown> | null): ApiUsage[] {
  if (!cost) return [];
  const cached = (cost.cached ?? {}) as Record<string, unknown>;
  const rows: [ApiUsage["provider"], string, string][] = [
    ["twelvelabs", "twelvelabs_usd", "twelvelabs"],
    ["openai_whisper", "whisper_usd", "whisper"],
    ["openai_brief", "brief_usd", "brief"],
    ["openai_plan", "plan_usd", "plan"],
  ];
  return rows.map(([provider, key, cacheKey]) => ({
    provider,
    costCents: (num(cost[key]) ?? 0) * 100,
    cached: Boolean(cached[cacheKey]),
  }));
}

function variationsOf(raw: unknown): AdminVariation[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((v, i) => {
    const o = (v ?? {}) as Record<string, unknown>;
    const versions = Array.isArray(o.versions) ? (o.versions as Record<string, unknown>[]) : [];
    const active = num(o.active) ?? 0;
    const current = versions[active] ?? versions[0] ?? {};
    return {
      slot: i + 1,
      strategy: String(o.strategy ?? `Cut ${i + 1}`),
      title: typeof current.title === "string" ? current.title : null,
      status: String(o.status ?? "pending"),
      versions: versions.length,
      durationS: num(current.duration_s),
    };
  });
}

function toJob(row: JobRow): AdminJob {
  const stage = stageOf(row);
  const usage = usageOf(row.cost);
  const seconds = row.stage_seconds ?? {};
  const stages: StageEvent[] = Object.entries(seconds)
    .filter(([k]) => STAGES.includes(k as JobStage))
    .map(([k, v]) => ({ stage: k as JobStage, durationMs: Math.round((num(v) ?? 0) * 1000) }))
    .sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage));
  return {
    id: row.id,
    userId: row.user_id,
    fileName: row.file_name || "video",
    durationS: num(row.source_s),
    category: row.category,
    product: row.product,
    stage,
    createdAt: ms(row.created_at) ?? 0,
    updatedAt: ms(row.updated_at) ?? 0,
    finishedAt: ms(row.finished_at),
    error: stage === "failed" ? row.error || "Failed without a message" : null,
    detail: isFinishedStage(stage) ? null : row.detail || null,
    attempts: row.attempts,
    tokenRefunded: row.token_refunded,
    captions: Boolean(row.options?.captions),
    retryable: stage === "failed" && Boolean(row.source_key),
    costCents: usage.reduce((s, u) => s + u.costCents, 0),
    apiUsage: usage,
    stages,
    wallClockS: num(row.wall_clock_s),
    variations: variationsOf(row.variations),
    warnings: Array.isArray(row.warnings) ? (row.warnings as unknown[]).map(String) : [],
  };
}

/* -------------------------------------------------------------------------- */
/* Billing                                                                    */
/* -------------------------------------------------------------------------- */

type StripeRead = {
  mode: BillingSnapshot["mode"];
  subs: Stripe.Subscription[];
  invoices: Stripe.Invoice[];
  error: string | null;
  ms: number | null;
};

/* Started the moment the page asks, alongside the database reads, and
   matched against the accounts once both are in. */
async function fetchStripe(): Promise<StripeRead> {
  const api = stripe();
  if (!api) return { mode: "off", subs: [], invoices: [], error: "No Stripe key on the website.", ms: null };
  const mode = (process.env.STRIPE_SECRET_KEY ?? "").includes("_live_") ? "live" : "test";
  const start = Date.now();
  try {
    const [subs, invoices] = await withTimeout(
      Promise.all([
        api.subscriptions.list({ status: "all", limit: 100, expand: ["data.customer"] }),
        api.invoices.list({ limit: 40, expand: ["data.customer"] }),
      ]),
      "Stripe"
    );
    return { mode, subs: subs.data, invoices: invoices.data, error: null, ms: Date.now() - start };
  } catch (e) {
    return {
      mode,
      subs: [],
      invoices: [],
      error: `Stripe could not be read: ${e instanceof Error ? e.message : String(e)}`,
      ms: null,
    };
  }
}

function readBilling(users: AdminUser[], read: StripeRead): BillingSnapshot {
  const empty: BillingSnapshot = {
    mode: read.mode,
    error: read.error,
    subscriptions: [],
    invoices: [],
    mismatches: [],
    mrrCents: 0,
    currency: "usd",
  };
  if (read.error) return empty;
  const mode = read.mode;

  const byCustomer = new Map(users.filter((u) => u.stripeCustomerId).map((u) => [u.stripeCustomerId, u]));
  const emailOf = (c: string | Stripe.Customer | Stripe.DeletedCustomer | null) =>
    c && typeof c === "object" && !("deleted" in c && c.deleted) ? ((c as Stripe.Customer).email ?? "") : "";
  const idOf = (c: string | Stripe.Customer | Stripe.DeletedCustomer | null) =>
    typeof c === "string" ? c : (c?.id ?? "");

  const subscriptions: BillingSubscription[] = read.subs.map((s) => {
    const item = s.items.data[0];
    const customerId = idOf(s.customer);
    const owner = byCustomer.get(customerId);
    const end = item?.current_period_end ?? null;
    return {
      id: s.id,
      customerId,
      email: emailOf(s.customer) || owner?.email || "",
      userId: (s.metadata?.user_id as string | undefined) ?? owner?.id ?? null,
      plan: planForPrice(item?.price),
      status: s.status,
      amountCents: (item?.price.unit_amount ?? 0) * (item?.quantity ?? 1),
      currency: item?.price.currency ?? "usd",
      currentPeriodEnd: end ? end * 1000 : null,
      cancelAtPeriodEnd: s.cancel_at_period_end || s.cancel_at !== null,
      createdAt: s.created * 1000,
    };
  });

  const invoiceRows: BillingInvoice[] = read.invoices.map((i) => ({
    id: i.id ?? "",
    email: emailOf(i.customer) || i.customer_email || "",
    status: i.status ?? "draft",
    totalCents: i.total,
    taxCents: (i.total_taxes ?? []).reduce((s, t) => s + t.amount, 0),
    currency: i.currency,
    createdAt: i.created * 1000,
    url: i.hosted_invoice_url ?? null,
    reason: i.billing_reason ?? null,
  }));

  const live = subscriptions.filter((s) => KEEPS_PLAN.has(s.status));
  const mrrCents = live.reduce((sum, s) => sum + s.amountCents, 0);

  // Where the database and Stripe disagree. Either is a bug worth seeing:
  // someone paying and not getting the plan, or the other way round.
  const mismatches: BillingMismatch[] = [];
  const liveById = new Map(live.map((s) => [s.id, s]));
  for (const u of users) {
    if (u.plan !== "free" && (!u.stripeSubscriptionId || !liveById.has(u.stripeSubscriptionId))) {
      const sub = u.stripeSubscriptionId ? subscriptions.find((s) => s.id === u.stripeSubscriptionId) : null;
      mismatches.push({
        userId: u.id,
        email: u.email,
        databasePlan: u.plan,
        stripePlan: sub?.plan ?? null,
        detail: sub
          ? `On ${getPlan(u.plan).name} here, but the subscription in Stripe is ${sub.status}.`
          : `On ${getPlan(u.plan).name} here, with no subscription in Stripe behind it.`,
      });
    } else if (u.stripeSubscriptionId && liveById.has(u.stripeSubscriptionId)) {
      const sub = liveById.get(u.stripeSubscriptionId)!;
      if (sub.plan && sub.plan !== u.plan) {
        mismatches.push({
          userId: u.id,
          email: u.email,
          databasePlan: u.plan,
          stripePlan: sub.plan,
          detail: `On ${getPlan(u.plan).name} here, paying for ${getPlan(sub.plan).name} in Stripe.`,
        });
      }
    }
  }
  for (const s of live) {
    const owner = users.find((u) => u.id === s.userId || u.stripeCustomerId === s.customerId);
    if (owner && owner.stripeSubscriptionId !== s.id && owner.plan === "free") {
      mismatches.push({
        userId: owner.id,
        email: owner.email,
        databasePlan: owner.plan,
        stripePlan: s.plan,
        detail: `Paying in Stripe (${s.status}), but on Free here. The webhook may have missed an event.`,
      });
    }
  }

  return {
    mode,
    error: null,
    subscriptions,
    invoices: invoiceRows,
    mismatches,
    mrrCents,
    currency: subscriptions[0]?.currency ?? "usd",
  };
}

/* -------------------------------------------------------------------------- */
/* Health                                                                     */
/* -------------------------------------------------------------------------- */

type PipelineHealth = {
  ok: boolean;
  checks: Record<string, boolean>;
  working: number;
  slots: number;
  missing?: string[];
};

async function readPipeline(): Promise<{ health: PipelineHealth | null; ms: number | null; error: string | null }> {
  const base = (process.env.NEXT_PUBLIC_PIPELINE_URL ?? "").replace(/\/$/, "");
  if (!base) return { health: null, ms: null, error: "No pipeline address on the website." };
  try {
    const { value, ms: took } = await timed(() =>
      withTimeout(fetch(`${base}/health`, { cache: "no-store" }), "The pipeline")
    );
    const body = (await value.json().catch(() => null)) as PipelineHealth | null;
    return { health: body, ms: took, error: value.ok ? null : `answered ${value.status}` };
  } catch (e) {
    return { health: null, ms: null, error: e instanceof Error ? e.message : String(e) };
  }
}

function services(
  pipeline: Awaited<ReturnType<typeof readPipeline>>,
  dbMs: number | null,
  dbError: string | null,
  billing: BillingSnapshot,
  stripeMs: number | null
): ServiceHealth[] {
  const c = pipeline.health?.checks ?? {};
  const reached = pipeline.health !== null;
  // Storage and the AI keys are checked by the pipeline. If it did not
  // answer, they are unknown rather than broken.
  const check = (key: string): ServiceHealth["status"] =>
    !reached ? "unknown" : c[key] ? "operational" : "down";

  return [
    {
      key: "pipeline",
      name: "Pipeline",
      description: "Railway, cuts the videos",
      status: !reached ? "down" : pipeline.health?.ok ? "operational" : "degraded",
      latencyMs: pipeline.ms,
      detail: !reached
        ? `Not reachable: ${pipeline.error}`
        : pipeline.health?.ok
          ? `${pipeline.health.working} of ${pipeline.health.slots} slots busy`
          : `Not ready: ${Object.entries(c).filter(([, v]) => !v).map(([k]) => k).join(", ") || pipeline.error}`,
    },
    {
      key: "database",
      name: "Supabase",
      description: "Accounts, sign in, jobs, tokens",
      status: dbError ? "down" : "operational",
      latencyMs: dbMs,
      detail: dbError ?? "Read for this page",
    },
    {
      key: "storage",
      name: "Cloudflare R2",
      description: "Uploads and finished videos",
      status: check("storage"),
      latencyMs: null,
      detail: !reached ? "The pipeline did not answer" : c.storage ? "The pipeline reaches the bucket" : "The pipeline cannot reach the bucket",
    },
    {
      key: "openai",
      name: "OpenAI",
      description: "Transcription and planning",
      status: check("openai_key"),
      latencyMs: null,
      detail: !reached ? "The pipeline did not answer" : c.openai_key ? "Key set on the pipeline" : "No key on the pipeline",
    },
    {
      key: "twelvelabs",
      name: "TwelveLabs",
      description: "Watching the footage",
      status: check("twelvelabs_key"),
      latencyMs: null,
      detail: !reached ? "The pipeline did not answer" : c.twelvelabs_key ? "Key set on the pipeline" : "No key on the pipeline",
    },
    {
      key: "stripe",
      name: "Stripe",
      description: "Payments",
      status: billing.mode === "off" || billing.error ? "down" : "operational",
      latencyMs: stripeMs,
      detail: billing.error ?? (billing.mode === "test" ? "Test mode, no real money" : "Live mode"),
    },
  ];
}

/* -------------------------------------------------------------------------- */
/* The whole snapshot                                                         */
/* -------------------------------------------------------------------------- */

export async function loadAdminSnapshot(admin: AdminSnapshot["admin"]): Promise<AdminSnapshot> {
  const now = Date.now();
  const problems: string[] = [];
  const db = supabaseAdmin();

  const empty: AdminSnapshot = {
    now,
    admin,
    users: [],
    jobs: [],
    ledger: [],
    actions: [],
    waitlist: [],
    feedback: [],
    services: [],
    queue: { depth: 0, processing: 0, slots: null, oldestWaitS: 0 },
    billing: { mode: "off", error: null, subscriptions: [], invoices: [], mismatches: [], mrrCents: 0, currency: "usd" },
    problems: ["The website has no Supabase service key, so there is nothing to show."],
  };
  if (!db) return empty;

  const pipelineP = readPipeline();
  const stripeP = fetchStripe();

  let dbMs: number | null = null;
  let dbError: string | null = null;

  const read = async <T,>(label: string, work: () => Promise<{ data: T | null; error: { message: string } | null }>): Promise<T | null> => {
    try {
      const { value, ms: took } = await timed(() => withTimeout(work(), label));
      if (dbMs === null || took > dbMs) dbMs = took;
      if (value.error) throw new Error(value.error.message);
      return value.data;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      problems.push(`${label} could not be read: ${msg}`);
      dbError ??= msg;
      return null;
    }
  };

  const [authUsers, profiles, jobRows, ledgerRows, actionRows, waitRows, feedbackRows] = await Promise.all([
    allAuthUsers(db).catch((e) => {
      problems.push(`Sign in details could not be read: ${e instanceof Error ? e.message : String(e)}`);
      return [] as User[];
    }),
    read<ProfileRow[]>("Accounts", async () =>
      await db.from("profiles").select("*").order("created_at", { ascending: false }).limit(5000)
    ),
    // The column list is built at runtime, so the client cannot type it.
    read<JobRow[]>("Jobs", async () =>
      (await db.from("jobs").select(JOB_COLUMNS).order("created_at", { ascending: false }).limit(JOB_LIMIT)) as unknown as {
        data: JobRow[] | null;
        error: { message: string } | null;
      }
    ),
    read<Record<string, unknown>[]>("Token history", async () =>
      await db.from("token_events").select("*").order("id", { ascending: false }).limit(LEDGER_LIMIT)
    ),
    read<Record<string, unknown>[]>("Staff record", async () =>
      await db.from("admin_actions").select("*").order("id", { ascending: false }).limit(ACTION_LIMIT)
    ),
    read<Record<string, unknown>[]>("Waitlist", async () =>
      await db.from("waitlist").select("*").order("created_at", { ascending: false }).limit(5000)
    ),
    read<Record<string, unknown>[]>("Product feedback", async () =>
      await db.from("feedback_posts").select("*").order("votes", { ascending: false }).limit(2000)
    ),
  ]);

  const authById = new Map(authUsers.map((u) => [u.id, u]));
  const users = (profiles ?? []).map((p) => toUser(p, authById.get(p.id), now));
  const jobs = (jobRows ?? []).map(toJob);

  const ledger: LedgerEntry[] = (ledgerRows ?? []).map((r) => ({
    id: Number(r.id),
    userId: String(r.user_id),
    delta: Number(r.delta),
    balance: Number(r.balance),
    reason: r.reason as LedgerReason,
    jobId: (r.job_id as string | null) ?? null,
    actorId: (r.actor as string | null) ?? null,
    note: (r.note as string | null) ?? null,
    createdAt: ms(r.created_at as string) ?? 0,
  }));

  const actions: AdminAction[] = (actionRows ?? []).map((r) => ({
    id: Number(r.id),
    actorId: String(r.actor),
    action: String(r.action),
    targetUser: (r.target_user as string | null) ?? null,
    targetJob: (r.target_job as string | null) ?? null,
    detail: (r.detail as Record<string, unknown>) ?? {},
    createdAt: ms(r.created_at as string) ?? 0,
  }));

  const waitlist: WaitlistEntry[] = (waitRows ?? []).map((r) => ({
    id: String(r.id),
    email: String(r.email ?? ""),
    company: (r.company as string | null) || null,
    role: (r.business_type as string | null) ?? null,
    spend: (r.ad_spend as string | null) ?? null,
    channel: Array.isArray(r.platforms) && r.platforms.length ? (r.platforms as string[]).join(", ") : null,
    platforms: Array.isArray(r.platforms) ? (r.platforms as unknown[]).map(String) : [],
    challenge: (r.challenge as string | null) || null,
    beta: typeof r.beta_access === "boolean" ? r.beta_access : null,
    createdAt: ms(r.created_at as string) ?? 0,
    surveyed: Boolean(r.survey_completed),
  }));

  const feedback: FeedbackEntry[] = (feedbackRows ?? []).map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    title: String(r.title ?? ""),
    details: String(r.details ?? ""),
    category: isCategory(r.category) ? r.category : "feature",
    status: isStatus(r.status) ? r.status : "open",
    votes: Number(r.votes ?? 0),
    hidden: Boolean(r.hidden),
    attachment: r.attachment_key ? String(r.attachment_name ?? "File") : null,
    createdAt: ms(r.created_at as string) ?? 0,
  }));

  const stripeRead = await stripeP;
  const billing = readBilling(users, stripeRead);
  if (billing.error) problems.push(billing.error);
  const pipeline = await pipelineP;
  if (pipeline.error) problems.push(`The pipeline: ${pipeline.error}`);

  const waiting = jobs.filter((j) => j.stage === "queued");
  const queue: QueueHealth = {
    depth: waiting.length,
    processing: jobs.filter((j) => !["queued", "uploading", "ready", "failed"].includes(j.stage)).length,
    slots: pipeline.health?.slots ?? null,
    oldestWaitS: waiting.length
      ? Math.round((now - Math.min(...waiting.map((j) => j.createdAt))) / 1000)
      : 0,
  };

  return {
    now,
    admin,
    users,
    jobs,
    ledger,
    actions,
    waitlist,
    feedback,
    services: services(pipeline, dbMs, dbError, billing, stripeRead.ms),
    queue,
    billing,
    problems,
  };
}
