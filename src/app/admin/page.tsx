"use client";

import Link from "next/link";
import { useMemo } from "react";
import { motion } from "framer-motion";
import { ArrowRight, CheckCircle2, CircleAlert, Clock, History, TriangleAlert } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-provider";
import { DailyBars } from "@/components/admin/chart";
import {
  EmptyState,
  Panel,
  PanelHeader,
  StatTile,
  StatusDot,
} from "@/components/admin/primitives";
import { ACTION_LABEL, type ServiceStatus } from "@/lib/admin-types";
import {
  dailySeries,
  fmtAgo,
  fmtAmount,
  fmtCents,
  fmtElapsed,
  fmtNum,
  overviewStats,
} from "@/lib/admin-stats";

const STATUS_WORD: Record<ServiceStatus, string> = {
  operational: "Working",
  degraded: "Needs a look",
  down: "Not working",
  unknown: "Unknown",
};

export default function AdminOverview() {
  const { users, jobs, services, queue, billing, actions, now, href } = useAdmin();

  const down = services.filter((s) => s.status === "down").length;
  const series = useMemo(() => dailySeries(jobs, 14, now), [jobs, now]);
  const stats = useMemo(
    () => overviewStats(users, jobs, billing, queue.depth, queue.oldestWaitS, down, now),
    [users, jobs, billing, queue.depth, queue.oldestWaitS, down, now]
  );

  const paying = users.filter((u) => u.plan !== "free").length;
  const byId = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const recentFailures = useMemo(
    () =>
      jobs
        .filter((j) => j.stage === "failed")
        .sort((a, b) => (b.finishedAt ?? b.updatedAt) - (a.finishedAt ?? a.updatedAt))
        .slice(0, 6),
    [jobs]
  );

  const ready7 = jobs.filter((j) => j.stage === "ready" && j.createdAt >= now - 7 * 86_400_000);
  const timed = ready7.filter((j) => j.wallClockS);
  const avgSeconds = timed.length ? timed.reduce((s, j) => s + (j.wallClockS ?? 0), 0) / timed.length : 0;

  return (
    <div className="flex flex-col gap-5">
      {/* Alerts. Nothing here means nothing needs doing. */}
      {stats.alerts.length > 0 && (
        <div className="flex flex-col gap-2">
          {stats.alerts.map((a, i) => (
            <motion.div
              key={a.id}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3, delay: i * 0.05 }}
              className={`flex flex-wrap items-start gap-3 rounded-xl px-4 py-3 ring-1 ${
                a.tone === "danger"
                  ? "bg-red-500/[0.06] ring-red-500/20"
                  : "bg-amber-500/[0.07] ring-amber-500/20"
              }`}
            >
              <span
                className={`mt-px shrink-0 ${
                  a.tone === "danger" ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {a.tone === "danger" ? <CircleAlert size={16} /> : <TriangleAlert size={16} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-bold">{a.title}</p>
                <p className="mt-0.5 text-[11px] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                  {a.detail}
                </p>
              </div>
              {a.href && (
                <Link
                  href={href(a.href)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-bold shadow-sm ring-1 ring-black/10 transition-colors hover:bg-black/[0.03] dark:bg-white/10 dark:text-white dark:ring-white/15"
                >
                  {a.cta}
                  <ArrowRight size={11} />
                </Link>
              )}
            </motion.div>
          ))}
        </div>
      )}

      {/* Today */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label="Signups today"
          value={fmtNum(stats.signupsToday)}
          delta={stats.signupsDelta}
          deltaLabel="vs yesterday"
          href={href("/users")}
        />
        <StatTile
          label="Paying"
          value={fmtNum(paying)}
          hint={`${fmtAmount(billing.mrrCents, billing.currency)} a month`}
          tone={paying ? "brand" : "neutral"}
          href={href("/billing")}
        />
        <StatTile
          label="Finished today"
          value={fmtNum(stats.processedToday)}
          delta={stats.processedDelta}
          deltaLabel="vs yesterday"
          series={series.map((d) => d.total)}
        />
        <StatTile
          label="In progress"
          value={fmtNum(stats.inFlight)}
          hint={`${queue.depth} waiting, ${queue.processing} working`}
          href={href("/jobs?filter=active")}
        />
        <StatTile
          label="Failed, 7 days"
          value={`${stats.failureRate.toFixed(1)}%`}
          hint={`${stats.failed7} of ${fmtNum(stats.total7)} uploads`}
          tone={stats.failureRate > 10 ? "danger" : stats.total7 ? "success" : "neutral"}
          href={href("/jobs?filter=failed")}
        />
        <StatTile
          label="AI spend today"
          value={fmtCents(stats.spendToday)}
          hint={`${fmtCents(stats.spendDelta >= 0 ? stats.spendDelta : -stats.spendDelta)} ${stats.spendDelta >= 0 ? "more" : "less"} than yesterday`}
          href={href("/ai-usage")}
        />
      </div>

      {/* Throughput, cost and the line */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <PanelHeader
            title="Uploads, last 14 days"
            subtitle="Every upload by the day it arrived, failures in red on top"
          />
          <div className="p-4">
            <DailyBars data={series} />
          </div>
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel className="p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
              AI cost per finished upload, 7 days
            </p>
            <p className="mt-1.5 text-3xl font-bold tabular-nums tracking-tight">
              {ready7.length ? fmtCents(stats.costPerVideo) : "None yet"}
            </p>
            <p className="mt-2 text-[11px] leading-relaxed text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
              {ready7.length
                ? `Average of ${ready7.length} upload${ready7.length === 1 ? "" : "s"}, ${fmtElapsed(avgSeconds * 1000)} each from start to finish. TwelveLabs and OpenAI, as the pipeline priced each call. Railway and storage are billed separately.`
                : "Shows once an upload finishes. Each one records what its AI calls cost."}
            </p>
          </Panel>

          <Panel className="p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
              The line
            </p>
            <div className="mt-2.5 grid grid-cols-3 gap-3">
              <QueueStat label="Waiting" value={String(queue.depth)} warn={queue.depth > 6} />
              <QueueStat
                label="Working"
                value={queue.slots === null ? String(queue.processing) : `${queue.processing}/${queue.slots}`}
              />
              <QueueStat
                label="Longest wait"
                value={queue.depth ? fmtElapsed(queue.oldestWaitS * 1000) : "None"}
                warn={queue.oldestWaitS > 300}
              />
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
              {queue.slots === null
                ? "The pipeline did not answer, so how many it works on at once is unknown."
                : `The pipeline works on ${queue.slots} upload${queue.slots === 1 ? "" : "s"} at once. MAX_CONCURRENT_JOBS on Railway sets it.`}
            </p>
          </Panel>
        </div>
      </div>

      {/* Health and recent failures */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <span id="health" className="block scroll-mt-24" />
          <PanelHeader
            title="System health"
            subtitle="Checked when this page was read. The pipeline reports on storage and the AI keys."
          />
          <ul className="divide-y divide-[var(--color-border-subtle)] dark:divide-[var(--color-border-dark-subtle)]">
            {services.map((s) => (
              <li key={s.key} className="flex items-center gap-3 px-4 py-2.5">
                <StatusDot status={s.status} pulse />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">{s.name}</p>
                  <p className="truncate text-[11px] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                    {s.description}
                  </p>
                </div>
                <div className="min-w-0 max-w-[55%] shrink-0 text-right">
                  <p
                    className={`text-[11px] font-bold ${
                      s.status === "operational"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : s.status === "degraded"
                          ? "text-amber-600 dark:text-amber-400"
                          : s.status === "unknown"
                            ? "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]"
                            : "text-red-600 dark:text-red-400"
                    }`}
                  >
                    {STATUS_WORD[s.status]}
                  </p>
                  <p className="truncate text-[10px] tabular-nums text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                    {s.latencyMs !== null ? `${s.latencyMs}ms, ` : ""}
                    {s.detail}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel>
          <PanelHeader
            title="Recent failures"
            action={
              <Link
                href={href("/jobs?filter=failed")}
                className="text-[11px] font-bold text-brand-600 hover:underline dark:text-brand-400"
              >
                All failures
              </Link>
            }
          />
          {recentFailures.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <CheckCircle2 size={20} className="text-emerald-500" />
              <p className="text-xs font-semibold">No failures on record</p>
            </div>
          ) : (
            <ul className="divide-y divide-[var(--color-border-subtle)] dark:divide-[var(--color-border-dark-subtle)]">
              {recentFailures.map((j) => (
                <li key={j.id}>
                  <Link
                    href={href(`/jobs?job=${j.id}`)}
                    className="flex items-start gap-2.5 px-4 py-2.5 transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                  >
                    <CircleAlert size={14} className="mt-0.5 shrink-0 text-red-500" />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-[12px] font-semibold">{j.error}</p>
                      <p className="truncate text-[11px] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                        {byId.get(j.userId)?.email ?? j.userId}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="flex items-center justify-end gap-1 text-[10px] tabular-nums text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                        <Clock size={9} />
                        {fmtAgo(j.finishedAt ?? j.updatedAt, now)}
                      </p>
                      {!j.tokenRefunded && (
                        <span className="mt-0.5 inline-block rounded bg-red-500/10 px-1.5 py-px font-mono text-[9px] font-semibold uppercase text-red-600 dark:text-red-400">
                          Token kept
                        </span>
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Who changed what */}
      <Panel>
        <PanelHeader
          title="Staff record"
          subtitle="Every change made from this admin, newest first"
        />
        {actions.length === 0 ? (
          <EmptyState
            icon={<History size={18} />}
            title="Nothing changed from here yet"
            detail="Token adjustments, returned tokens, retries and suspensions are listed here with who made them."
          />
        ) : (
          <ul className="divide-y divide-[var(--color-border-subtle)] dark:divide-[var(--color-border-dark-subtle)]">
            {actions.slice(0, 10).map((a) => {
              const actor = byId.get(a.actorId);
              const target = a.targetUser ? byId.get(a.targetUser) : null;
              const delta = typeof a.detail.delta === "number" ? a.detail.delta : null;
              const note = typeof a.detail.note === "string" ? a.detail.note : "";
              return (
                <li key={a.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-4 py-2.5 text-[12px]">
                  <span className="font-semibold">{actor?.name ?? "Staff"}</span>
                  <span className="text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                    {(ACTION_LABEL[a.action] ?? a.action).toLowerCase()}
                    {delta !== null ? ` (${delta > 0 ? "+" : ""}${delta})` : ""}
                  </span>
                  {target && (
                    <Link
                      href={href(`/users?user=${target.id}`)}
                      className="truncate font-medium text-brand-600 hover:underline dark:text-brand-400"
                    >
                      {target.email}
                    </Link>
                  )}
                  {!target && a.targetJob && (
                    <Link
                      href={href(`/jobs?job=${a.targetJob}`)}
                      className="truncate font-mono text-[11px] text-brand-600 hover:underline dark:text-brand-400"
                    >
                      {a.targetJob}
                    </Link>
                  )}
                  {note && (
                    <span className="min-w-0 truncate italic text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                      {note}
                    </span>
                  )}
                  <span className="ml-auto shrink-0 text-[11px] tabular-nums text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                    {fmtAgo(a.createdAt, now)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </div>
  );
}

function QueueStat({ label, value, warn = false }: { label: string; value: string; warn?: boolean }) {
  return (
    <div>
      <p className={`text-lg font-bold tabular-nums ${warn ? "text-amber-600 dark:text-amber-400" : ""}`}>
        {value}
      </p>
      <p className="text-[10px] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">{label}</p>
    </div>
  );
}
