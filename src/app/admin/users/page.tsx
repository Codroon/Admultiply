"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Ban,
  ExternalLink,
  Film,
  Minus,
  Plus,
  Search,
  UserCheck,
  Users as UsersIcon,
} from "lucide-react";
import { useAdmin } from "@/components/admin/admin-provider";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { DataTable, type Column } from "@/components/admin/data-table";
import { Drawer } from "@/components/admin/drawer";
import { DetailRow, EmptyState, Meter, Panel, SectionTitle } from "@/components/admin/primitives";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PLANS, getPlan, type PlanId } from "@/lib/plans";
import { LEDGER_LABEL, type AdminUser } from "@/lib/admin-types";
import { fmtAgo, fmtCents, fmtDate, jobsFor, ledgerFor, userCost } from "@/lib/admin-stats";

export default function UsersPage() {
  return (
    <Suspense fallback={<Panel className="h-96 animate-pulse" />}>
      <UsersView />
    </Suspense>
  );
}

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

function UsersView() {
  const params = useSearchParams();
  const { users, jobs, now } = useAdmin();

  const [query, setQuery] = useState("");
  const [plan, setPlan] = useState<PlanId | "all">("all");
  const [status, setStatus] = useState<"all" | "active" | "suspended">(
    params.get("status") === "suspended" ? "suspended" : "all"
  );
  const [selectedId, setSelectedId] = useState<string | null>(params.get("user"));

  const jobCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const j of jobs) m.set(j.userId, (m.get(j.userId) ?? 0) + 1);
    return m;
  }, [jobs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (plan !== "all" && u.plan !== plan) return false;
      if (status !== "all" && u.status !== status) return false;
      if (q && !`${u.name} ${u.email} ${u.id} ${u.stripeCustomerId ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [users, query, plan, status]);

  const selected = users.find((u) => u.id === selectedId) ?? null;

  const columns: Column<AdminUser>[] = [
    {
      key: "name",
      header: "User",
      sortValue: (u) => u.name.toLowerCase(),
      render: (u) => (
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-400 to-brand-600 text-[11px] font-bold uppercase text-white">
            {u.name.charAt(0)}
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-semibold">{u.name}</span>
              {u.role === "admin" && (
                <span className="rounded bg-brand-500/12 px-1 py-px font-mono text-[9px] font-semibold uppercase text-brand-600 dark:text-brand-400">
                  Staff
                </span>
              )}
            </span>
            <span className={`block truncate text-[11px] ${muted}`}>{u.email}</span>
          </span>
        </div>
      ),
    },
    {
      key: "plan",
      header: "Plan",
      sortValue: (u) => getPlan(u.plan).price,
      render: (u) => (
        <span className="inline-flex items-center gap-1.5">
          <Badge tone={u.plan === "free" ? "neutral" : "brand"}>{getPlan(u.plan).name}</Badge>
          {u.cancelAtPeriodEnd && <span className={`text-[10px] ${muted}`}>ending</span>}
        </span>
      ),
    },
    {
      key: "tokens",
      header: "Tokens",
      align: "right",
      sortValue: (u) => u.tokens,
      hideOnMobile: true,
      render: (u) => (
        <div className="ml-auto w-20">
          <span className="text-[12px] font-semibold tabular-nums">
            {u.tokens} <span className="text-[var(--color-ink-muted)]">/ {u.monthlyTokens}</span>
          </span>
          <Meter value={u.tokens} max={u.monthlyTokens} tone={u.tokens === 0 ? "danger" : "brand"} className="mt-1" />
        </div>
      ),
    },
    {
      key: "jobs",
      header: "Uploads",
      align: "right",
      hideOnMobile: true,
      sortValue: (u) => jobCounts.get(u.id) ?? 0,
      render: (u) => <span className="tabular-nums">{jobCounts.get(u.id) ?? 0}</span>,
    },
    {
      key: "status",
      header: "Status",
      sortValue: (u) => u.status,
      render: (u) =>
        u.status === "active" ? (
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Active
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-red-600 dark:text-red-400">
            <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
            Suspended
          </span>
        ),
    },
    {
      key: "lastActive",
      header: "Last sign in",
      align: "right",
      hideOnMobile: true,
      sortValue: (u) => u.lastActiveAt ?? 0,
      render: (u) => (
        <span className={`text-[11px] ${muted}`}>{u.lastActiveAt ? fmtAgo(u.lastActiveAt, now) : "Never"}</span>
      ),
    },
    {
      key: "joined",
      header: "Joined",
      align: "right",
      hideOnMobile: true,
      sortValue: (u) => u.createdAt,
      render: (u) => <span className={`text-[11px] ${muted}`}>{fmtDate(u.createdAt)}</span>,
    },
  ];

  const selectCls =
    "rounded-lg border border-[var(--color-border-subtle)] bg-white px-2.5 py-2 text-[12px] font-medium focus:border-brand-500 focus:outline-none dark:border-[var(--color-border-dark-subtle)] dark:bg-[var(--color-surface-dark-card)]";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-0 sm:w-auto sm:flex-1 sm:max-w-xs">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-ink-muted)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email or ID"
            className="w-full rounded-lg border border-[var(--color-border-subtle)] bg-white py-2 pl-8 pr-3 text-base outline-none transition-colors focus:border-brand-500 dark:border-[var(--color-border-dark-subtle)] dark:bg-[var(--color-surface-dark-card)] sm:text-[12px]"
          />
        </div>
        <select value={plan} onChange={(e) => setPlan(e.target.value as PlanId | "all")} className={selectCls}>
          <option value="all">All plans</option>
          {PLANS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={selectCls}>
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="suspended">Suspended</option>
        </select>
        <span className={`ml-auto text-[11px] tabular-nums ${muted}`}>
          {filtered.length.toLocaleString("en-US")} of {users.length.toLocaleString("en-US")}
        </span>
      </div>

      <Panel>
        <DataTable
          rows={filtered}
          columns={columns}
          rowKey={(u) => u.id}
          onRowClick={(u) => setSelectedId(u.id)}
          isRowActive={(u) => u.id === selectedId}
          initialSort={{ key: "joined", dir: "desc" }}
          empty={
            <EmptyState
              icon={<UsersIcon size={20} />}
              title={users.length ? "No accounts match those filters" : "No accounts yet"}
              detail={users.length ? "Clear the search or widen the plan and status filters." : "Accounts appear here as people sign up."}
            />
          }
        />
      </Panel>

      {selected && <UserDrawer key={selected.id} user={selected} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function UserDrawer({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const { jobs, ledger, users, admin, billing, now, busy, href, adjustTokens, setSuspended } = useAdmin();
  const [delta, setDelta] = useState(1);
  const [note, setNote] = useState("");
  const [confirmSuspend, setConfirmSuspend] = useState(false);

  const plan = getPlan(user.plan);
  const entries = ledgerFor(ledger, user.id).slice(0, 15);
  const mine = jobsFor(jobs, user.id);
  const ready = mine.filter((j) => j.stage === "ready");
  const failed = mine.filter((j) => j.stage === "failed");
  const recuts = ready.flatMap((j) => j.variations).reduce((s, v) => s + Math.max(0, v.versions - 1), 0);
  const nameOf = (id: string | null) => (id ? (users.find((u) => u.id === id)?.name ?? "Staff") : null);
  const stripe = billing.mode === "test" ? "https://dashboard.stripe.com/test" : "https://dashboard.stripe.com";
  const self = user.id === admin.id;

  const refill = user.stripeSubscriptionId
    ? user.currentPeriodEnd
      ? `${user.cancelAtPeriodEnd ? "Plan ends" : "Renews"} ${fmtDate(user.currentPeriodEnd)}`
      : undefined
    : user.tokensRenewAt
      ? `Refills ${fmtDate(user.tokensRenewAt)}`
      : undefined;

  const change = Math.max(-500, Math.min(500, delta));

  return (
    <>
      <Drawer
        open
        onClose={onClose}
        title={user.name}
        subtitle={user.email}
        footer={
          <div className="flex gap-2">
            <Button
              variant={user.status === "active" ? "danger" : "primary"}
              size="md"
              className="flex-1"
              disabled={self || busy}
              title={self ? "You cannot suspend your own account" : undefined}
              onClick={() => (user.status === "active" ? setConfirmSuspend(true) : setSuspended(user.id, false))}
            >
              {user.status === "active" ? (
                <>
                  <Ban size={14} />
                  Suspend
                </>
              ) : (
                <>
                  <UserCheck size={14} />
                  Reactivate
                </>
              )}
            </Button>
            <Link href={href(`/jobs?user=${user.id}`)} className="flex-1">
              <Button variant="secondary" size="md" className="w-full">
                <Film size={14} />
                Their jobs
              </Button>
            </Link>
          </div>
        }
      >
        <div className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={user.plan === "free" ? "neutral" : "brand"}>{plan.name}</Badge>
            <Badge tone={user.status === "active" ? "success" : "danger"}>
              {user.status === "active" ? "Active" : "Suspended"}
            </Badge>
            <Badge>{user.provider === "google" ? "Google sign in" : "Email sign in"}</Badge>
            {user.role === "admin" && <Badge tone="info">Staff</Badge>}
          </div>

          {/* Balance */}
          <div>
            <SectionTitle hint={refill}>Token balance</SectionTitle>
            <Panel className="p-3.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-bold tabular-nums">{user.tokens}</span>
                <span className={`text-xs ${muted}`}>
                  {plan.name} gives {user.monthlyTokens} a month
                </span>
              </div>
              <Meter value={user.tokens} max={user.monthlyTokens} className="mt-2" />

              {/* Goes through the database, which records it in the token
                  history and the staff record with your name on it. */}
              <div className="mt-3.5 border-t border-[var(--color-border-subtle)] pt-3 dark:border-[var(--color-border-dark-subtle)]">
                <p className="text-[11px] font-bold">Give or take tokens</p>
                <div className="mt-2 flex items-center gap-2">
                  <div className="flex items-center rounded-lg border border-[var(--color-border-subtle)] dark:border-[var(--color-border-dark-subtle)]">
                    <button
                      type="button"
                      onClick={() => setDelta((d) => Math.max(-500, d - 1))}
                      aria-label="One fewer"
                      className="flex h-8 w-8 items-center justify-center text-[var(--color-ink-muted)] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <Minus size={13} />
                    </button>
                    <span
                      className={`w-11 text-center text-[13px] font-bold tabular-nums ${
                        change > 0 ? "text-emerald-600 dark:text-emerald-400" : change < 0 ? "text-red-600 dark:text-red-400" : ""
                      }`}
                    >
                      {change > 0 ? "+" : ""}
                      {change}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDelta((d) => Math.min(500, d + 1))}
                      aria-label="One more"
                      className="flex h-8 w-8 items-center justify-center text-[var(--color-ink-muted)] transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                    >
                      <Plus size={13} />
                    </button>
                  </div>
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    maxLength={300}
                    placeholder="Why (kept in the record)"
                    className="min-w-0 flex-1 rounded-lg border border-[var(--color-border-subtle)] bg-transparent px-2.5 py-2 text-base outline-none focus:border-brand-500 dark:border-[var(--color-border-dark-subtle)] sm:text-[12px]"
                  />
                </div>
                <Button
                  size="sm"
                  className="mt-2 w-full"
                  disabled={change === 0 || busy}
                  loading={busy}
                  onClick={() => {
                    adjustTokens(user.id, change, note);
                    setNote("");
                    setDelta(1);
                  }}
                >
                  {change >= 0 ? `Give ${change} token${change === 1 ? "" : "s"}` : `Take ${-change} token${change === -1 ? "" : "s"}`}
                </Button>
                {user.tokens + change < 0 && (
                  <p className={`mt-1.5 text-[10px] ${muted}`}>The balance stops at 0.</p>
                )}
              </div>
            </Panel>
          </div>

          {/* Usage */}
          <div>
            <SectionTitle>Usage</SectionTitle>
            <div className="grid grid-cols-2 gap-2.5">
              <MiniStat label="Uploads" value={String(mine.length)} />
              <MiniStat label="Finished" value={String(ready.length)} />
              <MiniStat label="Re-cuts asked for" value={String(recuts)} />
              <MiniStat label="Failed" value={String(failed.length)} tone={failed.length ? "danger" : "neutral"} />
            </div>
            <Panel className="mt-2.5 p-3">
              <DetailRow label="AI cost, all time">{fmtCents(userCost(jobs, user.id))}</DetailRow>
              <DetailRow label="Plan price">{plan.price ? `$${plan.price} a month` : "Free"}</DetailRow>
            </Panel>
          </div>

          {/* Subscription */}
          <div>
            <SectionTitle>Subscription</SectionTitle>
            <Panel className="p-3">
              {user.stripeSubscriptionId ? (
                <>
                  <DetailRow label="Status">{user.subscriptionStatus ?? "Unknown"}</DetailRow>
                  {user.currentPeriodEnd && (
                    <DetailRow label={user.cancelAtPeriodEnd ? "Ends" : "Renews"}>{fmtDate(user.currentPeriodEnd)}</DetailRow>
                  )}
                  <StripeRow label="Subscription" id={user.stripeSubscriptionId} url={`${stripe}/subscriptions/${user.stripeSubscriptionId}`} />
                </>
              ) : (
                <DetailRow label="Status">{user.plan === "free" ? "None, on Free" : "Plan set by hand, nothing in Stripe"}</DetailRow>
              )}
              {user.stripeCustomerId && (
                <StripeRow label="Customer" id={user.stripeCustomerId} url={`${stripe}/customers/${user.stripeCustomerId}`} />
              )}
            </Panel>
          </div>

          {/* Token history, written by the database on every change */}
          <div>
            <SectionTitle hint="Newest first">Token history</SectionTitle>
            <Panel className="divide-y divide-[var(--color-border-subtle)] dark:divide-[var(--color-border-dark-subtle)]">
              {entries.length === 0 && <p className={`px-3 py-4 text-center text-[11px] ${muted}`}>No changes yet</p>}
              {entries.map((e) => (
                <div key={e.id} className="flex items-center gap-3 px-3 py-2">
                  <span
                    className={`w-9 shrink-0 text-[13px] font-bold tabular-nums ${
                      e.delta > 0 ? "text-emerald-600 dark:text-emerald-400" : e.delta < 0 ? "text-red-600 dark:text-red-400" : ""
                    }`}
                  >
                    {e.delta > 0 ? "+" : ""}
                    {e.delta}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12px] font-semibold">
                      {LEDGER_LABEL[e.reason] ?? e.reason}
                      <span className={`ml-1.5 font-normal ${muted}`}>balance {e.balance}</span>
                    </p>
                    {(e.note || e.actorId) && (
                      <p className={`truncate text-[10px] ${muted}`}>
                        {[e.note, e.actorId ? `by ${nameOf(e.actorId)}` : null].filter(Boolean).join(", ")}
                      </p>
                    )}
                  </div>
                  <span className={`shrink-0 text-[10px] tabular-nums ${muted}`}>{fmtAgo(e.createdAt, now)}</span>
                </div>
              ))}
            </Panel>
          </div>

          {/* Account */}
          <div>
            <SectionTitle>Account</SectionTitle>
            <Panel className="p-3">
              <DetailRow label="ID" mono>
                {user.id}
              </DetailRow>
              <DetailRow label="Joined">{fmtDate(user.createdAt)}</DetailRow>
              <DetailRow label="Last sign in">{user.lastActiveAt ? fmtAgo(user.lastActiveAt, now) : "Never"}</DetailRow>
            </Panel>
          </div>
        </div>
      </Drawer>

      <ConfirmDialog
        open={confirmSuspend}
        onClose={() => setConfirmSuspend(false)}
        onConfirm={() => setSuspended(user.id, true)}
        title={`Suspend ${user.name}?`}
        body="They cannot sign in, and are signed out within the hour at the latest. Their videos, tokens and any subscription stay as they are, so cancel the subscription in Stripe as well if billing should stop. Reactivate lifts it."
        confirmLabel="Suspend account"
        confirmWord="SUSPEND"
        danger
      />
    </>
  );
}

function StripeRow({ label, id, url }: { label: string; id: string; url: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <span className={`shrink-0 text-[11px] ${muted}`}>{label}</span>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-w-0 items-center gap-1 truncate font-mono text-[11px] font-semibold text-brand-600 hover:underline dark:text-brand-400"
      >
        <span className="truncate">{id}</span>
        <ExternalLink size={10} className="shrink-0" />
      </a>
    </div>
  );
}

function MiniStat({ label, value, tone = "neutral" }: { label: string; value: string; tone?: "neutral" | "danger" }) {
  return (
    <Panel className="p-3">
      <p className={`text-lg font-bold tabular-nums ${tone === "danger" && value !== "0" ? "text-red-600 dark:text-red-400" : ""}`}>
        {value}
      </p>
      <p className={`mt-0.5 text-[10px] leading-tight ${muted}`}>{label}</p>
    </Panel>
  );
}
