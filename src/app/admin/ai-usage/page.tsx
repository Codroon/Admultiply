"use client";

import { useMemo } from "react";
import Link from "next/link";
import { BarChart3, Coins } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-provider";
import { ShareBar } from "@/components/admin/chart";
import { EmptyState, Meter, Panel, PanelHeader, SectionTitle, StatTile } from "@/components/admin/primitives";
import { Badge } from "@/components/ui/badge";
import { getPlan } from "@/lib/plans";
import { contentStats, costStats, dailySeries, fmtCents, fmtElapsed, fmtNum } from "@/lib/admin-stats";

const PROVIDER_COLORS = ["bg-brand-500", "bg-brand-300", "bg-sky-400", "bg-emerald-400", "bg-zinc-400"];
const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const DAYS = 30;

export default function AiUsagePage() {
  const { jobs, users, ledger, now, href } = useAdmin();

  const cost = useMemo(() => costStats(jobs, users, ledger, now, DAYS), [jobs, users, ledger, now]);
  const made = useMemo(() => contentStats(jobs.filter((j) => j.createdAt >= now - DAYS * 86_400_000)), [jobs, now]);
  const series = useMemo(() => dailySeries(jobs, 14, now), [jobs, now]);
  const freePlan = getPlan("free");

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="AI spend today" value={fmtCents(cost.spendToday)} hint="TwelveLabs and OpenAI" series={series.map((d) => d.costCents)} />
        <StatTile label={`AI spend, ${DAYS} days`} value={fmtCents(cost.spendPeriod)} hint={`${fmtNum(cost.videosPeriod)} uploads finished`} />
        <StatTile
          label="Per finished upload"
          value={cost.videosPeriod ? fmtCents(cost.costPerVideo) : "None yet"}
          hint={cost.avgSeconds ? `${fmtElapsed(cost.avgSeconds * 1000)} each on average` : undefined}
        />
        <StatTile
          label="Spent on failures"
          value={fmtCents(cost.wasted)}
          hint="AI calls for uploads that failed"
          tone={cost.spendPeriod && cost.wasted > cost.spendPeriod * 0.05 ? "danger" : "neutral"}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <PanelHeader title="Where the money goes" subtitle={`Last ${DAYS} days, by AI call, as the pipeline priced each one`} />
          <div className="p-4">
            {cost.providers.length === 0 ? (
              <EmptyState icon={<BarChart3 size={18} />} title="No AI calls recorded yet" detail="Each finished upload records what its calls cost." />
            ) : (
              <>
                <ShareBar
                  segments={cost.providers.map((p, i) => ({
                    label: p.label,
                    value: p.cents,
                    color: PROVIDER_COLORS[i % PROVIDER_COLORS.length],
                  }))}
                />
                <ul className="mt-4 flex flex-col gap-2.5">
                  {cost.providers.map((p, i) => (
                    <li key={p.provider} className="flex items-center gap-3">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${PROVIDER_COLORS[i % PROVIDER_COLORS.length]}`} />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{p.label}</span>
                      <span className={`hidden shrink-0 text-[11px] tabular-nums sm:inline ${muted}`}>
                        {fmtNum(p.calls)} calls{p.cached ? `, ${fmtNum(p.cached)} from cache` : ""}
                      </span>
                      <span className="w-16 shrink-0 text-right text-[13px] font-semibold tabular-nums">{fmtCents(p.cents)}</span>
                      <span className={`w-10 shrink-0 text-right text-[11px] tabular-nums ${muted}`}>{p.share.toFixed(0)}%</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <p className={`mt-4 rounded-lg bg-black/[0.03] px-3 py-2 text-[11px] leading-relaxed dark:bg-white/[0.04] ${muted}`}>
              TwelveLabs is priced by the minute of video it watches, so it grows with the length of what people upload.
              The OpenAI calls are priced by the words in and out. A call answered from the pipeline&apos;s cache costs
              nothing. Railway, storage and email are billed separately and are not in these figures.
            </p>
          </div>
        </Panel>

        <Panel className="flex flex-col">
          <PanelHeader title="Free accounts" subtitle={`What they cost, last ${DAYS} days`} />
          <div className="flex flex-1 flex-col p-4">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-3xl font-bold tabular-nums tracking-tight">{fmtCents(cost.freeBurn)}</span>
              <Badge>{fmtNum(cost.freeUsers)} on Free</Badge>
            </div>
            <p className={`mt-1 text-[11px] ${muted}`}>
              {fmtCents(cost.freeBurn / Math.max(1, cost.freeUsers))} per free account, {freePlan.tokens} tokens each a month
            </p>

            <div className="mt-4 flex flex-col gap-2.5 border-t border-[var(--color-border-subtle)] pt-3.5 dark:border-[var(--color-border-dark-subtle)]">
              <SectionTitle hint="Everyone">Tokens, last {DAYS} days</SectionTitle>
              <TokenRow label="Given (refills, signups, plans)" value={cost.granted} tone="neutral" />
              <TokenRow label="Used on uploads" value={cost.consumed} tone="brand" />
              <TokenRow label="Returned after a failure" value={cost.refunded} tone="warning" />
              <TokenRow label="Staff changes, net" value={cost.adjusted} tone="info" signed />
            </div>
            <p className={`mt-auto pt-3 text-[10px] leading-relaxed ${muted}`}>
              Added up from the token history, which the database writes on every change to a balance.
            </p>
          </div>
        </Panel>
      </div>

      {/* What gets made */}
      <div>
        <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[13px] font-bold tracking-tight">What gets made</h2>
          <span className={`text-[11px] ${muted}`}>
            {fmtNum(made.ready)} finished uploads, {fmtNum(made.variations)} micro-ads, last {DAYS} days
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <Panel className="xl:col-span-2">
            <PanelHeader title="Cut styles the planner chose" subtitle="How often each kind of cut was made" />
            <div className="flex flex-col gap-3.5 p-4">
              {made.strategies.length === 0 && <p className={`py-6 text-center text-[12px] ${muted}`}>Nothing finished in this period.</p>}
              {made.strategies.slice(0, 8).map(([name, n], i) => (
                <div key={name}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13px] font-semibold">{name}</span>
                    <span className="shrink-0 text-[13px] font-bold tabular-nums">
                      {n}
                      <span className={`ml-1.5 text-[11px] font-normal ${muted}`}>
                        {((n / Math.max(1, made.variations)) * 100).toFixed(0)}%
                      </span>
                    </span>
                  </div>
                  <Meter value={n} max={made.strategies[0][1]} tone={i === 0 ? "brand" : "neutral"} className="mt-1.5" />
                </div>
              ))}
            </div>
          </Panel>

          <div className="flex flex-col gap-4">
            <Panel className="p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                How people use them
              </p>
              <div className="mt-2.5 flex flex-col gap-3">
                <Fact
                  label="Micro-ads re-cut at least once"
                  value={`${made.recutRate.toFixed(0)}%`}
                  meter={made.recutRate}
                  note={`${fmtNum(made.recut)} of ${fmtNum(made.variations)}. A high share can mean the first cut is missing the mark.`}
                />
                <Fact
                  label="Uploads with captions"
                  value={`${made.ready ? ((made.withCaptions / made.ready) * 100).toFixed(0) : 0}%`}
                  meter={made.ready ? (made.withCaptions / made.ready) * 100 : 0}
                />
                <div className="flex items-baseline justify-between">
                  <span className="text-[12px] font-medium">Average micro-ad length</span>
                  <span className="text-[15px] font-bold tabular-nums">{made.avgLength ? `${made.avgLength.toFixed(0)}s` : "?"}</span>
                </div>
              </div>
            </Panel>

            <Panel>
              <PanelHeader title="By category" subtitle="What the AI decided each upload was" />
              <ul className="divide-y divide-[var(--color-border-subtle)] dark:divide-[var(--color-border-dark-subtle)]">
                {made.categories.length === 0 && <li className={`px-4 py-4 text-center text-[11px] ${muted}`}>None yet</li>}
                {made.categories.slice(0, 6).map(([c, n]) => (
                  <li key={c} className="flex items-center gap-3 px-4 py-2">
                    <span className="min-w-0 flex-1 truncate text-[12px] font-medium capitalize">{c}</span>
                    <span className="shrink-0 text-[12px] font-semibold tabular-nums">{n}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      </div>

      <Panel>
        <PanelHeader title={`Highest AI cost, last ${DAYS} days`} subtitle="Shows heavy use and accounts that cost more than they pay" />
        {cost.topSpenders.length === 0 ? (
          <p className={`px-4 py-6 text-center text-[12px] ${muted}`}>No uploads in this period.</p>
        ) : (
          <ul className="divide-y divide-[var(--color-border-subtle)] dark:divide-[var(--color-border-dark-subtle)]">
            {cost.topSpenders.map((s) => {
              const u = s.user!;
              const revenue = getPlan(u.plan).price * 100;
              const upsideDown = s.cents > revenue;
              return (
                <li key={u.id}>
                  <Link
                    href={href(`/users?user=${u.id}`)}
                    className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-semibold">{u.name}</p>
                      <p className={`truncate text-[11px] ${muted}`}>{u.email}</p>
                    </div>
                    <Badge tone={u.plan === "free" ? "neutral" : "brand"}>{getPlan(u.plan).name}</Badge>
                    <span className={`hidden shrink-0 text-[11px] tabular-nums sm:inline ${muted}`}>
                      {s.jobs} upload{s.jobs === 1 ? "" : "s"}
                    </span>
                    <span className={`w-14 shrink-0 text-right text-[13px] font-semibold tabular-nums ${upsideDown ? "text-red-600 dark:text-red-400" : ""}`}>
                      {fmtCents(s.cents)}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <p className={`border-t border-[var(--color-border-subtle)] px-4 py-2 text-[10px] dark:border-[var(--color-border-dark-subtle)] ${muted}`}>
          Red means the AI cost is more than that account&apos;s plan price for a month.
        </p>
      </Panel>
    </div>
  );
}

function Fact({ label, value, meter, note }: { label: string; value: string; meter: number; note?: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12px] font-medium">{label}</span>
        <span className="text-[15px] font-bold tabular-nums">{value}</span>
      </div>
      <Meter value={meter} max={100} tone="neutral" className="mt-1.5" />
      {note && <p className={`mt-1 text-[10px] leading-relaxed ${muted}`}>{note}</p>}
    </div>
  );
}

function TokenRow({
  label,
  value,
  tone,
  signed = false,
}: {
  label: string;
  value: number;
  tone: "neutral" | "brand" | "warning" | "info";
  signed?: boolean;
}) {
  const color = {
    neutral: "text-[var(--color-ink)] dark:text-white",
    brand: "text-brand-600 dark:text-brand-400",
    warning: "text-amber-600 dark:text-amber-400",
    info: "text-sky-600 dark:text-sky-400",
  }[tone];

  return (
    <div className="flex items-center justify-between gap-3">
      <span className={`flex items-center gap-1.5 text-[12px] ${muted}`}>
        <Coins size={11} className="opacity-50" />
        {label}
      </span>
      <span className={`text-[13px] font-bold tabular-nums ${color}`}>
        {signed && value > 0 ? "+" : ""}
        {fmtNum(value)}
      </span>
    </div>
  );
}
