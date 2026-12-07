"use client";

import { useMemo, useState } from "react";
import { Download, ListChecks, Search } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-provider";
import { DataTable, type Column } from "@/components/admin/data-table";
import { EmptyState, Meter, Panel, PanelHeader, StatTile } from "@/components/admin/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import type { WaitlistEntry } from "@/lib/admin-types";
import { fmtAgo, fmtDate, fmtNum } from "@/lib/admin-stats";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

/* "Under $5,000" is the one answer below the line; anything else is a
   business already spending real money on ads. */
const isQualified = (w: WaitlistEntry) => Boolean(w.spend) && !/^under/i.test(w.spend ?? "");

function tally(values: (string | null | undefined)[]) {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

export default function WaitlistPage() {
  const { waitlist, now } = useAdmin();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [onlySurveyed, setOnlySurveyed] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return waitlist.filter((w) => {
      if (onlySurveyed && !w.surveyed) return false;
      if (q && !`${w.email} ${w.company ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [waitlist, query, onlySurveyed]);

  const answered = useMemo(() => waitlist.filter((w) => w.role || w.spend || w.platforms.length || w.challenge), [waitlist]);
  const last7 = waitlist.filter((w) => w.createdAt >= now - 7 * 86_400_000).length;
  const wantBeta = waitlist.filter((w) => w.beta === true).length;

  const breakdowns = useMemo(
    () =>
      [
        { title: "Who they are", rows: tally(answered.map((w) => w.role)) },
        { title: "Monthly ad spend", rows: tally(answered.map((w) => w.spend)) },
        { title: "Platforms they use", rows: tally(answered.flatMap((w) => w.platforms)) },
        { title: "Biggest challenge", rows: tally(answered.map((w) => w.challenge)) },
      ] as const,
    [answered]
  );

  const exportCsv = () => {
    const header = ["email", "company", "business", "monthly_spend", "platforms", "challenge", "beta_access", "signed_up"];
    const rows = filtered.map((w) => [
      w.email,
      w.company ?? "",
      w.role ?? "",
      w.spend ?? "",
      w.platforms.join("; "),
      w.challenge ?? "",
      w.beta === null ? "" : w.beta ? "yes" : "no",
      new Date(w.createdAt).toISOString(),
    ]);
    // A leading = + - or @ makes a spreadsheet run the cell as a formula, so
    // anything typed into the form that starts with one is quoted as text.
    const cell = (c: string) => `"${(/^[=+\-@]/.test(c) ? `'${c}` : c).replace(/"/g, '""')}"`;
    const csv = [header, ...rows].map((r) => r.map((c) => cell(String(c))).join(",")).join("\n");

    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `admultiply-waitlist-${filtered.length}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast(`Exported ${filtered.length} rows`);
  };

  const columns: Column<WaitlistEntry>[] = [
    {
      key: "email",
      header: "Email",
      sortValue: (w) => w.email,
      render: (w) => <span className="block max-w-[16rem] truncate font-medium">{w.email}</span>,
    },
    {
      key: "company",
      header: "Company",
      hideOnMobile: true,
      sortValue: (w) => w.company ?? "",
      render: (w) => <span className={`block max-w-[12rem] truncate text-[12px] ${muted}`}>{w.company ?? ""}</span>,
    },
    {
      key: "role",
      header: "Business",
      hideOnMobile: true,
      sortValue: (w) => w.role ?? "",
      render: (w) => (w.role ? <Badge>{w.role}</Badge> : null),
    },
    {
      key: "spend",
      header: "Ad spend",
      hideOnMobile: true,
      sortValue: (w) => w.spend ?? "",
      render: (w) => (w.spend ? <span className="text-[12px] tabular-nums">{w.spend}</span> : null),
    },
    {
      key: "beta",
      header: "Beta",
      hideOnMobile: true,
      sortValue: (w) => (w.beta ? 1 : 0),
      render: (w) => (w.beta ? <Badge tone="brand">Yes</Badge> : null),
    },
    {
      key: "created",
      header: "Joined",
      align: "right",
      sortValue: (w) => w.createdAt,
      render: (w) => (
        <span className={`text-[11px] ${muted}`} title={fmtDate(w.createdAt)}>
          {fmtAgo(w.createdAt, now)}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="On the waitlist" value={fmtNum(waitlist.length)} hint={`${fmtNum(last7)} in the last 7 days`} />
        <StatTile
          label="Answered the survey"
          value={waitlist.length ? `${((answered.length / waitlist.length) * 100).toFixed(0)}%` : "0%"}
          hint={`${fmtNum(answered.length)} people`}
        />
        <StatTile label="Spend $5,000+ a month" value={fmtNum(answered.filter(isQualified).length)} hint="On ads, by their own answer" tone="success" />
        <StatTile label="Want early access" value={fmtNum(wantBeta)} hint="Said yes to the beta" tone={wantBeta ? "brand" : "neutral"} />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {breakdowns.map(({ title, rows }) => {
          const max = rows[0]?.[1] ?? 1;
          return (
            <Panel key={title}>
              <PanelHeader title={title} subtitle={`${fmtNum(answered.length)} answered`} />
              <div className="flex flex-col gap-2.5 p-4">
                {rows.length === 0 && <p className={`py-3 text-center text-[11px] ${muted}`}>No answers yet</p>}
                {rows.slice(0, 7).map(([label, count]) => (
                  <div key={label}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[12px] font-medium">{label}</span>
                      <span className="shrink-0 text-[12px] font-semibold tabular-nums">
                        {count}
                        <span className={`ml-1 font-normal ${muted}`}>
                          {((count / Math.max(1, answered.length)) * 100).toFixed(0)}%
                        </span>
                      </span>
                    </div>
                    <Meter value={count} max={max} className="mt-1" />
                  </div>
                ))}
              </div>
            </Panel>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-xs">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search email or company"
            className="w-full rounded-lg border border-[var(--color-border-subtle)] bg-white py-2 pl-8 pr-3 text-base outline-none transition-colors focus:border-brand-500 dark:border-[var(--color-border-dark-subtle)] dark:bg-[var(--color-surface-dark-card)] sm:text-[12px]"
          />
        </div>
        <button
          onClick={() => setOnlySurveyed((s) => !s)}
          className={`rounded-lg px-2.5 py-2 text-[12px] font-semibold transition-colors ${
            onlySurveyed
              ? "bg-brand-500/12 text-brand-600 ring-1 ring-brand-500/25 dark:text-brand-400"
              : "text-[var(--color-ink-muted)] hover:bg-black/[0.04] dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/5"
          }`}
        >
          Finished the survey
        </button>
        <Button variant="secondary" size="sm" className="ml-auto" onClick={exportCsv} disabled={!filtered.length}>
          <Download size={13} />
          Export CSV
        </Button>
      </div>

      <Panel>
        <DataTable
          rows={filtered}
          columns={columns}
          rowKey={(w) => w.id}
          initialSort={{ key: "created", dir: "desc" }}
          empty={
            <EmptyState
              icon={<ListChecks size={20} />}
              title={waitlist.length ? "Nobody matches" : "Nobody on the waitlist yet"}
              detail={waitlist.length ? "Clear the search or the survey filter." : "Signups from the homepage form land here."}
            />
          }
        />
      </Panel>
    </div>
  );
}
