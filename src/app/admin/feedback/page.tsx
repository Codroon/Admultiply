"use client";

import { useMemo, useState } from "react";
import { Eye, EyeOff, MessageSquare, Paperclip, Search } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-provider";
import { DataTable, type Column } from "@/components/admin/data-table";
import { EmptyState, Panel, StatTile } from "@/components/admin/primitives";
import { Badge } from "@/components/ui/badge";
import type { FeedbackEntry } from "@/lib/admin-types";
import { fmtAgo, fmtDate, fmtNum } from "@/lib/admin-stats";
import { STATUSES, categoryLabel } from "@/lib/feedback";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

type Show = "all" | "feature" | "bug" | "hidden";

const SHOWS: { value: Show; label: string }[] = [
  { value: "all", label: "All" },
  { value: "feature", label: "Features" },
  { value: "bug", label: "Bug fixes" },
  { value: "hidden", label: "Hidden" },
];

/* What customers have asked for, most wanted first.

   Customers write these from Product feedback in their dashboard and vote
   for each other's, so the vote count is how many of them want a thing.
   From here a post is given a status, which customers see next to it, or
   hidden, which takes it off their list without deleting it. The attached
   file opens for staff and for the customer who attached it, nobody else. */
export default function FeedbackPage() {
  const { feedback, users, now, busy, setFeedbackStatus, setFeedbackHidden } = useAdmin();
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");

  const emailOf = useMemo(() => new Map(users.map((u) => [u.id, u.email])), [users]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return feedback.filter((f) => {
      if (show === "hidden" ? !f.hidden : f.hidden) return false;
      if ((show === "feature" || show === "bug") && f.category !== show) return false;
      if (q && !`${f.title} ${f.details} ${emailOf.get(f.userId) ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [feedback, query, show, emailOf]);

  const live = feedback.filter((f) => !f.hidden);
  const last7 = live.filter((f) => f.createdAt >= now - 7 * 86_400_000).length;
  const votes = live.reduce((sum, f) => sum + f.votes, 0);
  const openBugs = live.filter(
    (f) => f.category === "bug" && f.status !== "done" && f.status !== "declined"
  ).length;

  const columns: Column<FeedbackEntry>[] = [
    {
      key: "votes",
      header: "Votes",
      width: "72px",
      sortValue: (f) => f.votes,
      render: (f) => <span className="text-[13px] font-bold tabular-nums">{f.votes}</span>,
    },
    {
      key: "post",
      header: "Post",
      sortValue: (f) => f.title.toLowerCase(),
      render: (f) => (
        <div className="min-w-[14rem] max-w-[34rem] whitespace-normal py-0.5">
          <p className="text-[13px] font-semibold leading-snug [overflow-wrap:anywhere]">{f.title}</p>
          {f.details && (
            <p className={`mt-0.5 line-clamp-2 text-[12px] leading-snug [overflow-wrap:anywhere] ${muted}`} title={f.details}>
              {f.details}
            </p>
          )}
          {f.attachment && (
            <a
              href={`/api/feedback/${f.id}/attachment`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex max-w-full items-center gap-1 text-[11px] font-medium text-brand-600 hover:underline dark:text-brand-400"
            >
              <Paperclip size={11} className="shrink-0" />
              <span className="truncate">{f.attachment}</span>
            </a>
          )}
        </div>
      ),
    },
    {
      key: "category",
      header: "Category",
      hideOnMobile: true,
      sortValue: (f) => f.category,
      render: (f) => <Badge tone={f.category === "bug" ? "danger" : "neutral"}>{categoryLabel(f.category)}</Badge>,
    },
    {
      key: "status",
      header: "Status",
      sortValue: (f) => STATUSES.findIndex((s) => s.value === f.status),
      render: (f) => (
        <select
          aria-label={`Status of ${f.title}`}
          value={f.status}
          disabled={busy}
          onChange={(e) => setFeedbackStatus(f.id, e.target.value)}
          className="rounded-lg border border-[var(--color-border-subtle)] bg-white px-2 py-1.5 text-base font-medium outline-none transition-colors focus:border-brand-500 disabled:opacity-50 dark:border-[var(--color-border-dark-subtle)] dark:bg-[var(--color-surface-dark-card)] sm:text-[12px]"
        >
          {STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      ),
    },
    {
      key: "from",
      header: "From",
      hideOnMobile: true,
      sortValue: (f) => emailOf.get(f.userId) ?? "",
      render: (f) => (
        <span className={`block max-w-[14rem] truncate text-[12px] ${muted}`}>
          {emailOf.get(f.userId) ?? "Deleted account"}
        </span>
      ),
    },
    {
      key: "created",
      header: "Posted",
      hideOnMobile: true,
      align: "right",
      sortValue: (f) => f.createdAt,
      render: (f) => (
        <span className={`text-[11px] ${muted}`} title={fmtDate(f.createdAt)}>
          {fmtAgo(f.createdAt, now)}
        </span>
      ),
    },
    {
      key: "hide",
      header: "",
      align: "right",
      render: (f) => (
        <button
          type="button"
          disabled={busy}
          onClick={() => setFeedbackHidden(f.id, !f.hidden)}
          className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-semibold text-[var(--color-ink-muted)] transition-colors hover:bg-black/[0.05] hover:text-[var(--color-ink)] disabled:opacity-50 dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/[0.07] dark:hover:text-white"
        >
          {f.hidden ? <Eye size={13} /> : <EyeOff size={13} />}
          {f.hidden ? "Show" : "Hide"}
        </button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Posts" value={fmtNum(live.length)} hint={`${fmtNum(last7)} in the last 7 days`} />
        <StatTile label="Votes" value={fmtNum(votes)} hint="Across every post" />
        <StatTile
          label="Bugs not fixed yet"
          value={fmtNum(openBugs)}
          hint="Bug fixes not marked done"
          tone={openBugs ? "danger" : "neutral"}
        />
        <StatTile
          label="Hidden"
          value={fmtNum(feedback.length - live.length)}
          hint="Taken off the customers' list"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-0 sm:w-auto sm:max-w-xs sm:flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search posts or email"
            className="w-full rounded-lg border border-[var(--color-border-subtle)] bg-white py-2 pl-8 pr-3 text-base outline-none transition-colors focus:border-brand-500 dark:border-[var(--color-border-dark-subtle)] dark:bg-[var(--color-surface-dark-card)] sm:text-[12px]"
          />
        </div>
        {SHOWS.map((s) => (
          <button
            key={s.value}
            type="button"
            aria-pressed={show === s.value}
            onClick={() => setShow(s.value)}
            className={`rounded-lg px-2.5 py-2 text-[12px] font-semibold transition-colors ${
              show === s.value
                ? "bg-brand-500/12 text-brand-600 ring-1 ring-brand-500/25 dark:text-brand-400"
                : "text-[var(--color-ink-muted)] hover:bg-black/[0.04] dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/5"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      <Panel>
        <DataTable
          rows={filtered}
          columns={columns}
          rowKey={(f) => f.id}
          initialSort={{ key: "votes", dir: "desc" }}
          empty={
            <EmptyState
              icon={<MessageSquare size={20} />}
              title={feedback.length ? "Nothing matches" : "No feedback yet"}
              detail={
                feedback.length
                  ? "Clear the search or pick another filter."
                  : "Posts customers make from Product feedback in their dashboard land here."
              }
            />
          }
        />
      </Panel>
    </div>
  );
}
