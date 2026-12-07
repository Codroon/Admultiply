"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  CircleAlert,
  CircleDashed,
  Coins,
  Film,
  Loader2,
  RotateCcw,
  Search,
  User as UserIcon,
} from "lucide-react";
import { useAdmin } from "@/components/admin/admin-provider";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { DataTable, type Column } from "@/components/admin/data-table";
import { Drawer } from "@/components/admin/drawer";
import { DetailRow, EmptyState, Panel, SectionTitle } from "@/components/admin/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  PIPELINE_STAGES,
  PROVIDER_LABEL,
  STAGE_LABEL,
  isFinished,
  type AdminJob,
} from "@/lib/admin-types";
import { fmtAgo, fmtCents, fmtDateTime, fmtDuration, fmtElapsed } from "@/lib/admin-stats";

type Filter = "all" | "failed" | "unrefunded" | "inflight" | "ready";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

export default function JobsPage() {
  return (
    <Suspense fallback={<Panel className="h-96 animate-pulse" />}>
      <JobsView />
    </Suspense>
  );
}

function JobsView() {
  const params = useSearchParams();
  const { jobs, users, now, href } = useAdmin();

  const urlFilter = params.get("filter");
  const [filter, setFilter] = useState<Filter>(
    urlFilter === "failed" || urlFilter === "unrefunded"
      ? urlFilter
      : urlFilter === "active"
        ? "inflight"
        : "all"
  );
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(params.get("job"));
  const userFilter = params.get("user");

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const scoped = useMemo(
    () => (userFilter ? jobs.filter((j) => j.userId === userFilter) : jobs),
    [jobs, userFilter]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scoped.filter((j) => {
      if (filter === "failed" && j.stage !== "failed") return false;
      if (filter === "unrefunded" && !(j.stage === "failed" && !j.tokenRefunded)) return false;
      if (filter === "ready" && j.stage !== "ready") return false;
      if (filter === "inflight" && isFinished(j.stage)) return false;
      if (q) {
        const user = userById.get(j.userId);
        if (!`${j.id} ${j.fileName} ${j.product ?? ""} ${user?.email ?? ""} ${user?.name ?? ""}`.toLowerCase().includes(q))
          return false;
      }
      return true;
    });
  }, [scoped, filter, query, userById]);

  const selected = jobs.find((j) => j.id === selectedId) ?? null;
  const counts = useMemo(
    () => ({
      all: scoped.length,
      failed: scoped.filter((j) => j.stage === "failed").length,
      unrefunded: scoped.filter((j) => j.stage === "failed" && !j.tokenRefunded).length,
      inflight: scoped.filter((j) => !isFinished(j.stage)).length,
      ready: scoped.filter((j) => j.stage === "ready").length,
    }),
    [scoped]
  );

  const columns: Column<AdminJob>[] = [
    {
      key: "file",
      header: "Upload",
      sortValue: (j) => j.fileName.toLowerCase(),
      render: (j) => (
        <div className="min-w-0 max-w-[16rem]">
          <span className="block truncate text-[12px] font-semibold">{j.product || j.fileName}</span>
          <span className={`block truncate font-mono text-[10px] ${muted}`}>{j.id}</span>
        </div>
      ),
    },
    {
      key: "user",
      header: "Customer",
      hideOnMobile: true,
      sortValue: (j) => userById.get(j.userId)?.email ?? "",
      render: (j) => <span className="block max-w-[14rem] truncate text-[12px]">{userById.get(j.userId)?.email ?? j.userId}</span>,
    },
    {
      key: "stage",
      header: "Status",
      sortValue: (j) => j.stage,
      render: (j) => <StageBadge job={j} />,
    },
    {
      key: "length",
      header: "Length",
      align: "right",
      hideOnMobile: true,
      sortValue: (j) => j.durationS ?? 0,
      render: (j) => <span className={`text-[11px] ${muted}`}>{j.durationS ? fmtDuration(j.durationS) : "?"}</span>,
    },
    {
      key: "took",
      header: "Took",
      align: "right",
      hideOnMobile: true,
      sortValue: (j) => j.wallClockS ?? 0,
      render: (j) => <span className={`text-[11px] ${muted}`}>{j.wallClockS ? fmtElapsed(j.wallClockS * 1000) : ""}</span>,
    },
    {
      key: "cost",
      header: "AI cost",
      align: "right",
      sortValue: (j) => j.costCents,
      render: (j) => <span className="text-[12px] tabular-nums">{j.costCents ? fmtCents(j.costCents) : ""}</span>,
    },
    {
      key: "created",
      header: "Uploaded",
      align: "right",
      hideOnMobile: true,
      sortValue: (j) => j.createdAt,
      render: (j) => <span className={`text-[11px] ${muted}`}>{fmtAgo(j.createdAt, now)}</span>,
    },
  ];

  const FILTERS: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "inflight", label: "In progress", count: counts.inflight },
    { id: "failed", label: "Failed", count: counts.failed },
    { id: "unrefunded", label: "Token kept", count: counts.unrefunded },
    { id: "ready", label: "Finished", count: counts.ready },
  ];

  return (
    <div className="flex flex-col gap-4">
      {userFilter && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-brand-500/[0.07] px-3 py-2 text-[12px] ring-1 ring-brand-500/20">
          <UserIcon size={13} className="text-brand-500" />
          Jobs for <span className="font-semibold">{userById.get(userFilter)?.email ?? userFilter}</span>
          <Link href={href("/jobs")} className="ml-auto font-bold text-brand-600 hover:underline dark:text-brand-400">
            Show everyone&apos;s
          </Link>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition-colors ${
                filter === f.id
                  ? "bg-brand-500/12 text-brand-600 ring-1 ring-brand-500/25 dark:text-brand-400"
                  : "text-[var(--color-ink-muted)] hover:bg-black/[0.04] dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/5"
              }`}
            >
              {f.label}
              <span
                className={`rounded px-1 text-[10px] tabular-nums ${
                  f.id === "unrefunded" && f.count > 0
                    ? "bg-red-500/15 text-red-600 dark:text-red-400"
                    : "bg-black/[0.06] dark:bg-white/10"
                }`}
              >
                {f.count}
              </span>
            </button>
          ))}
        </div>

        <div className="relative w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-xs">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="File, product, job ID or customer"
            className="w-full rounded-lg border border-[var(--color-border-subtle)] bg-white py-2 pl-8 pr-3 text-base outline-none transition-colors focus:border-brand-500 dark:border-[var(--color-border-dark-subtle)] dark:bg-[var(--color-surface-dark-card)] sm:text-[12px]"
          />
        </div>
      </div>

      <Panel>
        <DataTable
          rows={filtered}
          columns={columns}
          rowKey={(j) => j.id}
          onRowClick={(j) => setSelectedId(j.id)}
          isRowActive={(j) => j.id === selectedId}
          initialSort={{ key: "created", dir: "desc" }}
          empty={
            <EmptyState
              icon={<Film size={20} />}
              title={jobs.length ? "Nothing in this filter" : "No uploads yet"}
              detail={
                jobs.length
                  ? "For failures and kept tokens, that is the good outcome."
                  : "Every upload shows here from the moment it starts."
              }
            />
          }
        />
      </Panel>

      {selected && <JobDrawer key={selected.id} job={selected} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function StageBadge({ job }: { job: AdminJob }) {
  if (job.stage === "ready")
    return (
      <Badge tone="success">
        <CheckCircle2 size={10} />
        Finished
      </Badge>
    );
  if (job.stage === "failed")
    return (
      <div className="flex flex-wrap items-center gap-1">
        <Badge tone="danger">
          <CircleAlert size={10} />
          Failed
        </Badge>
        {!job.tokenRefunded && (
          <Badge tone="warning">
            <Coins size={10} />
            Token kept
          </Badge>
        )}
      </div>
    );
  return (
    <Badge tone="info">
      <Loader2 size={10} className="animate-spin" />
      {STAGE_LABEL[job.stage]}
      {job.detail && job.stage === "rendering" ? ` ${job.detail}` : ""}
    </Badge>
  );
}

/* -------------------------------------------------------------------------- */

type StepState = "done" | "running" | "failed" | "pending";

/* The steps to draw. A finished job has the pipeline's own timings. One in
   progress is drawn from where it is now; the timings arrive when it ends. */
function stepsOf(job: AdminJob): { stage: (typeof PIPELINE_STAGES)[number]; state: StepState; ms: number | null }[] {
  const timed = new Map(job.stages.map((s) => [s.stage, s.durationMs]));
  if (job.stage === "ready" || (job.stage === "failed" && timed.size)) {
    return PIPELINE_STAGES.filter((s) => timed.has(s)).map((stage) => ({ stage, state: "done", ms: timed.get(stage) ?? null }));
  }
  const at = PIPELINE_STAGES.indexOf(job.stage);
  return PIPELINE_STAGES.map((stage, i) => ({
    stage,
    state: at === -1 ? "pending" : i < at ? "done" : i === at ? "running" : "pending",
    ms: null,
  }));
}

function JobDrawer({ job, onClose }: { job: AdminJob; onClose: () => void }) {
  const { users, now, busy, href, retryJob, refundToken } = useAdmin();
  const [confirm, setConfirm] = useState<"retry" | "refund" | null>(null);
  const user = users.find((u) => u.id === job.userId);
  const steps = stepsOf(job);
  const canRefund = (job.stage === "failed" || job.stage === "ready") && !job.tokenRefunded;
  const recuts = job.variations.reduce((s, v) => s + Math.max(0, v.versions - 1), 0);

  return (
    <>
      <Drawer
        open
        onClose={onClose}
        title={job.product || job.fileName}
        subtitle={<span className="font-mono">{job.id}</span>}
        footer={
          <div className="flex flex-wrap gap-2">
            {job.stage === "failed" && (
              <Button
                size="md"
                className="flex-1"
                disabled={!job.retryable || busy}
                onClick={() => setConfirm("retry")}
                title={job.retryable ? undefined : "The upload is not in storage, so there is nothing to run again"}
              >
                <RotateCcw size={14} />
                {job.retryable ? "Run again" : "Cannot run again"}
              </Button>
            )}
            {canRefund && (
              <Button variant="secondary" size="md" className="flex-1" disabled={busy} onClick={() => setConfirm("refund")}>
                <Coins size={14} />
                Return token
              </Button>
            )}
            {user && (
              <Link href={href(`/users?user=${user.id}`)} className="flex-1">
                <Button variant="secondary" size="md" className="w-full">
                  <UserIcon size={14} />
                  Customer
                </Button>
              </Link>
            )}
          </div>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <StageBadge job={job} />
            {job.attempts > 1 && <Badge>Picked up {job.attempts} times</Badge>}
            {job.captions && <Badge>Captions</Badge>}
            {job.category && <Badge>{job.category}</Badge>}
            {job.tokenRefunded && <Badge tone="success">Token returned</Badge>}
          </div>

          {/* Why it failed comes first: it is why this was opened */}
          {job.stage === "failed" && (
            <div className="rounded-xl bg-red-500/[0.06] p-3.5 ring-1 ring-red-500/20">
              <p className="flex items-center gap-1.5 text-[12px] font-bold text-red-600 dark:text-red-400">
                <CircleAlert size={13} />
                What the customer was told
              </p>
              <p className="mt-1.5 text-[12px] leading-relaxed">{job.error}</p>
              <p className="mt-2 text-[11px] font-semibold">
                {job.tokenRefunded ? (
                  <span className="text-emerald-600 dark:text-emerald-400">Their token was returned</span>
                ) : (
                  <span className="text-red-600 dark:text-red-400">Their token was not returned</span>
                )}
              </p>
              <p className={`mt-1 text-[10px] leading-relaxed ${muted}`}>
                The full error is in the pipeline&apos;s logs on Railway, around {fmtDateTime(job.finishedAt ?? job.updatedAt)}.
              </p>
            </div>
          )}

          {!isFinished(job.stage) && (
            <div className="rounded-xl bg-sky-500/[0.06] p-3.5 ring-1 ring-sky-500/20">
              <p className="text-[12px] font-bold">
                {STAGE_LABEL[job.stage]}
                {job.detail ? `, ${job.detail.replace(/…$/, "")}` : ""}
              </p>
              <p className={`mt-1 text-[11px] ${muted}`}>
                Last moved {fmtAgo(job.updatedAt, now)}. A job quiet for a few minutes goes back in the line by itself.
              </p>
            </div>
          )}

          {/* Timeline */}
          {steps.length > 0 && (
            <div>
              <SectionTitle hint={job.wallClockS ? `${fmtElapsed(job.wallClockS * 1000)} in all` : undefined}>
                Pipeline
              </SectionTitle>
              <Panel className="p-3.5">
                <ol className="flex flex-col">
                  {steps.map((s, i) => (
                    <li key={s.stage} className="flex gap-3">
                      <div className="flex flex-col items-center">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                            s.state === "done"
                              ? "bg-emerald-500 text-white"
                              : s.state === "running"
                                ? "bg-brand-500 text-white"
                                : "bg-black/[0.08] text-[var(--color-ink-muted)] dark:bg-white/10"
                          }`}
                        >
                          {s.state === "done" ? (
                            <CheckCircle2 size={11} strokeWidth={3} />
                          ) : s.state === "running" ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            <CircleDashed size={11} />
                          )}
                        </span>
                        {i < steps.length - 1 && (
                          <span className={`w-px flex-1 ${s.state === "done" ? "bg-emerald-500/40" : "bg-black/10 dark:bg-white/10"}`} />
                        )}
                      </div>
                      <div className="flex flex-1 items-baseline justify-between gap-2 pb-3">
                        <span className="text-[12px] font-semibold">{STAGE_LABEL[s.stage]}</span>
                        <span className={`text-[11px] tabular-nums ${muted}`}>{s.ms !== null ? fmtElapsed(s.ms) : ""}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              </Panel>
            </div>
          )}

          {/* The cuts */}
          {job.variations.length > 0 && (
            <div>
              <SectionTitle hint={recuts ? `${recuts} re-cut${recuts === 1 ? "" : "s"} asked for` : undefined}>
                Micro-ads
              </SectionTitle>
              <Panel className="divide-y divide-[var(--color-border-subtle)] dark:divide-[var(--color-border-dark-subtle)]">
                {job.variations.map((v) => (
                  <div key={v.slot} className="flex items-center gap-3 px-3 py-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-black/[0.05] text-[11px] font-bold dark:bg-white/10">
                      {v.slot}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-semibold">{v.title || v.strategy}</p>
                      <p className={`truncate text-[10px] ${muted}`}>
                        {[v.title ? v.strategy : null, v.durationS ? `${v.durationS.toFixed(0)}s` : null, v.versions > 1 ? `${v.versions} versions` : null]
                          .filter(Boolean)
                          .join(", ")}
                      </p>
                    </div>
                    <Badge tone={v.status === "ready" ? "success" : v.status === "failed" ? "danger" : "neutral"}>{v.status}</Badge>
                  </div>
                ))}
              </Panel>
            </div>
          )}

          {/* What it cost */}
          <div>
            <SectionTitle hint={job.costCents ? fmtCents(job.costCents) : undefined}>AI cost</SectionTitle>
            <Panel className="p-3">
              {job.apiUsage.length === 0 ? (
                <p className={`py-1 text-[11px] ${muted}`}>
                  {isFinished(job.stage) ? "Not recorded for this job." : "Recorded when the job finishes."}
                </p>
              ) : (
                job.apiUsage.map((u) => (
                  <DetailRow key={u.provider} label={PROVIDER_LABEL[u.provider]}>
                    {u.cached ? <span className={`font-normal ${muted}`}>from cache, </span> : null}
                    {fmtCents(u.costCents)}
                  </DetailRow>
                ))
              )}
            </Panel>
          </div>

          {job.warnings.length > 0 && (
            <div>
              <SectionTitle>Notes from the pipeline</SectionTitle>
              <Panel className="p-3">
                <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed">
                  {job.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </Panel>
            </div>
          )}

          <div>
            <SectionTitle>Details</SectionTitle>
            <Panel className="p-3">
              {user && (
                <div className="flex items-baseline justify-between gap-4 py-1.5">
                  <span className={`text-[11px] ${muted}`}>Customer</span>
                  <Link href={href(`/users?user=${user.id}`)} className="truncate text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400">
                    {user.email}
                  </Link>
                </div>
              )}
              <DetailRow label="File">{job.fileName}</DetailRow>
              {job.durationS !== null && <DetailRow label="Length">{fmtDuration(job.durationS)}</DetailRow>}
              <DetailRow label="Uploaded">{fmtDateTime(job.createdAt)}</DetailRow>
              {job.finishedAt && <DetailRow label="Ended">{fmtDateTime(job.finishedAt)}</DetailRow>}
            </Panel>
          </div>
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirm === "retry"}
        onClose={() => setConfirm(null)}
        onConfirm={() => retryJob(job.id)}
        title="Run this upload again?"
        body="It goes back in the line and the pipeline starts over. The customer is not charged another token. Most AI answers come from the cache, so it costs little."
        confirmLabel="Run again"
      />
      <ConfirmDialog
        open={confirm === "refund"}
        onClose={() => setConfirm(null)}
        onConfirm={() => refundToken(job.id, job.stage === "ready" ? "Returned for a finished job" : "")}
        title="Return their token?"
        body={
          job.stage === "ready"
            ? "This job finished, so only return it if the result was not usable. One token goes back on their balance and it is recorded with your name."
            : "One token goes back on their balance, recorded with your name. A job's token can only be returned once."
        }
        confirmLabel="Return token"
      />
    </>
  );
}
