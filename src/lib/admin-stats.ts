/* ---------------------------------------------------------------------------
   Figures worked out from the snapshot.

   Pure functions over what the server read, so every number on a page can be
   traced to the rows that made it. Each takes `now` from the snapshot rather
   than reading the clock, so the server and the browser draw the same thing.
--------------------------------------------------------------------------- */

import type {
  AdminJob,
  AdminUser,
  ApiProvider,
  BillingSnapshot,
  LedgerEntry,
} from "./admin-types";
import { PROVIDER_LABEL, isFinished } from "./admin-types";

export const DAY = 86_400_000;

export const startOfDay = (t: number) => {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

/* -------------------------------------------------------------------------- */
/* Per account                                                                */
/* -------------------------------------------------------------------------- */

export function ledgerFor(ledger: LedgerEntry[], userId: string): LedgerEntry[] {
  return ledger.filter((e) => e.userId === userId);
}

export function jobsFor(jobs: AdminJob[], userId: string): AdminJob[] {
  return jobs.filter((j) => j.userId === userId);
}

export function userCost(jobs: AdminJob[], userId: string): number {
  return jobs.filter((j) => j.userId === userId).reduce((s, j) => s + j.costCents, 0);
}

/* -------------------------------------------------------------------------- */
/* Time series                                                                */
/* -------------------------------------------------------------------------- */

export type DayBucket = {
  day: number;
  label: string;
  total: number;
  failed: number;
  costCents: number;
};

export function dailySeries(jobs: AdminJob[], days: number, now: number): DayBucket[] {
  const today = startOfDay(now);
  const buckets: DayBucket[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = today - i * DAY;
    buckets.push({
      day,
      label: new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }),
      total: 0,
      failed: 0,
      costCents: 0,
    });
  }
  const index = new Map(buckets.map((b, i) => [b.day, i]));
  for (const job of jobs) {
    const i = index.get(startOfDay(job.createdAt));
    if (i === undefined) continue;
    buckets[i].total++;
    buckets[i].costCents += job.costCents;
    if (job.stage === "failed") buckets[i].failed++;
  }
  return buckets;
}

/* -------------------------------------------------------------------------- */
/* Overview                                                                   */
/* -------------------------------------------------------------------------- */

export type Alert = {
  id: string;
  tone: "danger" | "warning";
  title: string;
  detail: string;
  href?: string;
  cta?: string;
};

export function overviewStats(
  users: AdminUser[],
  jobs: AdminJob[],
  billing: BillingSnapshot,
  queueDepth: number,
  oldestWaitS: number,
  downServices: number,
  now: number
) {
  const today = startOfDay(now);
  const since = (t: number) => jobs.filter((j) => j.createdAt >= t);
  const todayJobs = since(today);
  const yesterday = jobs.filter((j) => j.createdAt >= today - DAY && j.createdAt < today);
  const last7 = since(now - 7 * DAY);

  const signupsToday = users.filter((u) => u.createdAt >= today).length;
  const signupsYesterday = users.filter((u) => u.createdAt >= today - DAY && u.createdAt < today).length;

  const inFlight = jobs.filter((j) => !isFinished(j.stage)).length;
  const failed7 = last7.filter((j) => j.stage === "failed").length;
  const failureRate = last7.length ? (failed7 / last7.length) * 100 : 0;

  const spendToday = todayJobs.reduce((s, j) => s + j.costCents, 0);
  const spendYesterday = yesterday.reduce((s, j) => s + j.costCents, 0);

  const ready7 = last7.filter((j) => j.stage === "ready" && j.costCents > 0);
  const costPerVideo = ready7.length ? ready7.reduce((s, j) => s + j.costCents, 0) / ready7.length : 0;

  // A failed job that kept the customer's token. The database returns it
  // when a job fails, so one of these means something went wrong there.
  const unrefunded = jobs.filter((j) => j.stage === "failed" && !j.tokenRefunded);
  // A job that has sat in the same unfinished state for half an hour.
  const stuck = jobs.filter((j) => !isFinished(j.stage) && now - j.updatedAt > 30 * 60_000);

  const alerts: Alert[] = [];
  if (billing.mismatches.length) {
    alerts.push({
      id: "billing",
      tone: "danger",
      title: `${billing.mismatches.length} account${billing.mismatches.length === 1 ? "'s plan does" : "s' plans do"} not match Stripe`,
      detail: billing.mismatches[0].detail,
      href: "/billing",
      cta: "Review",
    });
  }
  if (unrefunded.length) {
    alerts.push({
      id: "unrefunded",
      tone: "danger",
      title: `${unrefunded.length} failed job${unrefunded.length === 1 ? "" : "s"} kept the customer's token`,
      detail: "A failed job should return its token by itself. Return it from the job.",
      href: "/jobs?filter=unrefunded",
      cta: "Review",
    });
  }
  if (stuck.length) {
    alerts.push({
      id: "stuck",
      tone: "warning",
      title: `${stuck.length} job${stuck.length === 1 ? " has" : "s have"} not moved for 30 minutes`,
      detail: "The pipeline puts a quiet job back in the line after a few minutes, so this usually means it is down.",
      href: "/jobs?filter=active",
      cta: "Inspect",
    });
  }
  if (queueDepth > 6 || oldestWaitS > 300) {
    alerts.push({
      id: "queue",
      tone: "warning",
      title: `${queueDepth} waiting, the oldest for ${Math.round(oldestWaitS / 60)} min`,
      detail: "More uploads than the pipeline works on at once. Raise MAX_CONCURRENT_JOBS on Railway if it lasts.",
    });
  }
  const lastHourFailed = jobs.filter((j) => j.stage === "failed" && (j.finishedAt ?? j.updatedAt) >= now - 3_600_000);
  if (lastHourFailed.length >= 3) {
    alerts.push({
      id: "failhour",
      tone: "danger",
      title: `${lastHourFailed.length} uploads failed in the last hour`,
      detail: `The latest said: ${lastHourFailed[0].error ?? "no message"}`,
      href: "/jobs?filter=failed",
      cta: "Inspect",
    });
  }
  if (last7.length >= 5 && failureRate > 10) {
    alerts.push({
      id: "failrate",
      tone: "danger",
      title: `${failureRate.toFixed(0)}% of jobs failed in the last 7 days`,
      detail: "Group the failures by message to find the cause.",
      href: "/jobs?filter=failed",
      cta: "Inspect",
    });
  }
  if (downServices > 0) {
    alerts.push({
      id: "services",
      tone: "danger",
      title: `${downServices} service${downServices === 1 ? " is" : "s are"} not working`,
      detail: "See system health below.",
    });
  }
  if (billing.mode === "test") {
    alerts.push({
      id: "testmode",
      tone: "warning",
      title: "Stripe is in test mode",
      detail: "Upgrades go through with Stripe's test card and nobody is charged. Switch to the live key before launch.",
    });
  }

  return {
    signupsToday,
    signupsDelta: signupsToday - signupsYesterday,
    processedToday: todayJobs.filter((j) => j.stage === "ready").length,
    processedDelta:
      todayJobs.filter((j) => j.stage === "ready").length - yesterday.filter((j) => j.stage === "ready").length,
    inFlight,
    failureRate,
    failed7,
    total7: last7.length,
    spendToday,
    spendDelta: spendToday - spendYesterday,
    costPerVideo,
    totalUsers: users.length,
    alerts,
  };
}

/* -------------------------------------------------------------------------- */
/* Cost and AI usage                                                          */
/* -------------------------------------------------------------------------- */

export function costStats(jobs: AdminJob[], users: AdminUser[], ledger: LedgerEntry[], now: number, days = 30) {
  const from = now - days * DAY;
  const period = jobs.filter((j) => j.createdAt >= from);
  const today = jobs.filter((j) => j.createdAt >= startOfDay(now));

  const byProvider = new Map<ApiProvider, { cents: number; calls: number; cached: number }>();
  for (const job of period) {
    for (const u of job.apiUsage) {
      const cur = byProvider.get(u.provider) ?? { cents: 0, calls: 0, cached: 0 };
      cur.cents += u.costCents;
      cur.calls += 1;
      if (u.cached) cur.cached += 1;
      byProvider.set(u.provider, cur);
    }
  }
  const total = [...byProvider.values()].reduce((s, v) => s + v.cents, 0);
  const providers = [...byProvider.entries()]
    .map(([provider, v]) => ({
      provider,
      label: PROVIDER_LABEL[provider],
      cents: v.cents,
      calls: v.calls,
      cached: v.cached,
      share: total ? (v.cents / total) * 100 : 0,
    }))
    .sort((a, b) => b.cents - a.cents);

  const periodLedger = ledger.filter((e) => e.createdAt >= from);
  // Only increases count as given or returned: a plan change can also lower
  // a balance, and that is not tokens handed out.
  const sumBy = (reasons: string[]) =>
    periodLedger.filter((e) => reasons.includes(e.reason) && e.delta > 0).reduce((s, e) => s + e.delta, 0);

  const freeIds = new Set(users.filter((u) => u.plan === "free").map((u) => u.id));
  const freeBurn = period.filter((j) => freeIds.has(j.userId)).reduce((s, j) => s + j.costCents, 0);

  const perUser = new Map<string, { cents: number; jobs: number }>();
  for (const job of period) {
    const cur = perUser.get(job.userId) ?? { cents: 0, jobs: 0 };
    cur.cents += job.costCents;
    cur.jobs += 1;
    perUser.set(job.userId, cur);
  }
  const topSpenders = [...perUser.entries()]
    .map(([userId, v]) => ({ user: users.find((u) => u.id === userId), ...v }))
    .filter((r) => r.user)
    .sort((a, b) => b.cents - a.cents)
    .slice(0, 8);

  const ready = period.filter((j) => j.stage === "ready" && j.costCents > 0);
  const avgSeconds = ready.filter((j) => j.wallClockS).length
    ? ready.reduce((s, j) => s + (j.wallClockS ?? 0), 0) / ready.filter((j) => j.wallClockS).length
    : 0;

  return {
    days,
    spendToday: today.reduce((s, j) => s + j.costCents, 0),
    spendPeriod: total,
    providers,
    costPerVideo: ready.length ? ready.reduce((s, j) => s + j.costCents, 0) / ready.length : 0,
    videosPeriod: ready.length,
    avgSeconds,
    granted: sumBy(["monthly_grant", "signup", "plan_change"]),
    consumed: periodLedger.filter((e) => e.reason === "job_reserve").reduce((s, e) => s + Math.abs(e.delta), 0),
    refunded: sumBy(["job_refund"]),
    adjusted: periodLedger.filter((e) => e.reason === "admin_adjust").reduce((s, e) => s + e.delta, 0),
    freeBurn,
    freeUsers: freeIds.size,
    topSpenders,
    wasted: period.filter((j) => j.stage === "failed").reduce((s, j) => s + j.costCents, 0),
  };
}

/* -------------------------------------------------------------------------- */
/* What gets made                                                             */
/* -------------------------------------------------------------------------- */

export function contentStats(jobs: AdminJob[]) {
  const ready = jobs.filter((j) => j.stage === "ready");
  const variations = ready.flatMap((j) => j.variations);

  const count = (values: string[]) => {
    const m = new Map<string, number>();
    for (const v of values) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };

  const recut = variations.filter((v) => v.versions > 1).length;
  const lengths = variations.map((v) => v.durationS).filter((d): d is number => d !== null);

  return {
    ready: ready.length,
    variations: variations.length,
    strategies: count(variations.map((v) => v.strategy)),
    categories: count(ready.map((j) => j.category ?? "Unknown")),
    recut,
    recutRate: variations.length ? (recut / variations.length) * 100 : 0,
    avgLength: lengths.length ? lengths.reduce((s, d) => s + d, 0) / lengths.length : 0,
    withCaptions: ready.filter((j) => j.captions).length,
  };
}

/* -------------------------------------------------------------------------- */
/* Formatting                                                                 */
/* -------------------------------------------------------------------------- */

export const fmtCents = (c: number) => (c >= 100 ? `$${(c / 100).toFixed(2)}` : `${c.toFixed(1)}¢`);

export const fmtMoney = (dollars: number) =>
  `$${dollars.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

// en-US so dollars read "$9.00" rather than "US$9.00"; pounds still read "£".
export const fmtAmount = (cents: number, currency = "usd") =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: currency.toUpperCase() });

export const fmtNum = (n: number) => n.toLocaleString("en-US");

export function fmtAgo(t: number, now: number): string {
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  return fmtDate(t);
}

export const fmtDate = (t: number) =>
  new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const fmtDateTime = (t: number) =>
  new Date(t).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }) + " UTC";

export const fmtDuration = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

export function fmtElapsed(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)}s`;
  const m = Math.floor(s / 60);
  return `${m}m ${Math.round(s % 60)}s`;
}
