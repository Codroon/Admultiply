"use client";

import { useMemo } from "react";
import Link from "next/link";
import { CircleAlert, CreditCard, ExternalLink, FileText, Info } from "lucide-react";
import { useAdmin } from "@/components/admin/admin-provider";
import { ShareBar } from "@/components/admin/chart";
import { DataTable, type Column } from "@/components/admin/data-table";
import { EmptyState, Panel, PanelHeader, StatTile } from "@/components/admin/primitives";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { PLANS, getPlan } from "@/lib/plans";
import type { BillingInvoice, BillingSubscription } from "@/lib/admin-types";
import { fmtAmount, fmtDate, fmtNum } from "@/lib/admin-stats";

/* Money, as Stripe has it, read live for each page load. The database's idea
   of each account's plan sits next to it, and where the two disagree it says
   so at the top: that is the bug worth catching early. */

const PLAN_COLORS: Record<string, string> = {
  free: "bg-zinc-300 dark:bg-zinc-600",
  plus: "bg-brand-300",
  starter: "bg-brand-400",
  creator: "bg-brand-500",
  pro: "bg-brand-600",
  business: "bg-brand-700",
};

/* The statuses in which a subscription keeps its plan (src/lib/billing.ts). */
const KEEPS_PLAN = new Set(["active", "trialing", "past_due"]);

const STATUS_TONE: Record<string, BadgeTone> = {
  active: "success",
  trialing: "info",
  past_due: "warning",
  unpaid: "danger",
  canceled: "neutral",
  incomplete: "warning",
  incomplete_expired: "neutral",
  paused: "neutral",
  paid: "success",
  open: "warning",
  void: "neutral",
  uncollectible: "danger",
  draft: "neutral",
};

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const words = (s: string) => s.replace(/_/g, " ");

export default function BillingPage() {
  const { users, billing, now, href } = useAdmin();
  const stripe = billing.mode === "test" ? "https://dashboard.stripe.com/test" : "https://dashboard.stripe.com";

  const live = useMemo(() => billing.subscriptions.filter((s) => KEEPS_PLAN.has(s.status)), [billing.subscriptions]);
  const paying = users.filter((u) => u.plan !== "free").length;
  const pastDue = live.filter((s) => s.status === "past_due").length;
  const ending = live.filter((s) => s.cancelAtPeriodEnd).length;
  const collected30 = billing.invoices
    .filter((i) => i.status === "paid" && i.createdAt >= now - 30 * 86_400_000)
    .reduce((s, i) => s + i.totalCents, 0);
  const tax30 = billing.invoices
    .filter((i) => i.status === "paid" && i.createdAt >= now - 30 * 86_400_000)
    .reduce((s, i) => s + i.taxCents, 0);

  const planRows = useMemo(
    () =>
      PLANS.map((p) => {
        const accounts = users.filter((u) => u.plan === p.id).length;
        const subs = live.filter((s) => s.plan === p.id);
        return { plan: p, accounts, subs: subs.length, mrr: subs.reduce((s, x) => s + x.amountCents, 0) };
      }),
    [users, live]
  );

  const userByEmail = useMemo(() => new Map(users.map((u) => [u.email.toLowerCase(), u])), [users]);
  const ownerOf = (s: { userId?: string | null; email: string }) =>
    (s.userId ? users.find((u) => u.id === s.userId) : undefined) ?? userByEmail.get(s.email.toLowerCase());

  const subColumns: Column<BillingSubscription>[] = [
    {
      key: "who",
      header: "Customer",
      sortValue: (s) => s.email,
      render: (s) => {
        const owner = ownerOf(s);
        return owner ? (
          <Link href={href(`/users?user=${owner.id}`)} className="block max-w-[16rem] truncate text-[12px] font-semibold hover:underline">
            {s.email || owner.email}
          </Link>
        ) : (
          <span className="block max-w-[16rem] truncate text-[12px]">{s.email || s.customerId}</span>
        );
      },
    },
    {
      key: "plan",
      header: "Plan",
      sortValue: (s) => (s.plan ? getPlan(s.plan).price : 0),
      render: (s) => <Badge tone="brand">{s.plan ? getPlan(s.plan).name : "Unknown price"}</Badge>,
    },
    {
      key: "status",
      header: "Status",
      sortValue: (s) => s.status,
      render: (s) => (
        <span className="inline-flex items-center gap-1.5">
          <Badge tone={STATUS_TONE[s.status] ?? "neutral"}>{words(s.status)}</Badge>
          {s.cancelAtPeriodEnd && KEEPS_PLAN.has(s.status) && <span className={`text-[10px] ${muted}`}>ending</span>}
        </span>
      ),
    },
    {
      key: "amount",
      header: "Price",
      align: "right",
      sortValue: (s) => s.amountCents,
      render: (s) => <span className="text-[12px] tabular-nums">{fmtAmount(s.amountCents, s.currency)}</span>,
    },
    {
      key: "period",
      header: "Renews or ends",
      align: "right",
      hideOnMobile: true,
      sortValue: (s) => s.currentPeriodEnd ?? 0,
      render: (s) => (
        <span className={`text-[11px] ${muted}`}>
          {KEEPS_PLAN.has(s.status) && s.currentPeriodEnd ? fmtDate(s.currentPeriodEnd) : ""}
        </span>
      ),
    },
    {
      key: "started",
      header: "Started",
      align: "right",
      hideOnMobile: true,
      sortValue: (s) => s.createdAt,
      render: (s) => <span className={`text-[11px] ${muted}`}>{fmtDate(s.createdAt)}</span>,
    },
    {
      key: "open",
      header: "",
      align: "right",
      render: (s) => <StripeIcon url={`${stripe}/subscriptions/${s.id}`} />,
    },
  ];

  const invoiceColumns: Column<BillingInvoice>[] = [
    {
      key: "who",
      header: "Customer",
      sortValue: (i) => i.email,
      render: (i) => <span className="block max-w-[16rem] truncate text-[12px]">{i.email}</span>,
    },
    {
      key: "status",
      header: "Status",
      sortValue: (i) => i.status,
      render: (i) => <Badge tone={STATUS_TONE[i.status] ?? "neutral"}>{words(i.status)}</Badge>,
    },
    {
      key: "total",
      header: "Charged",
      align: "right",
      sortValue: (i) => i.totalCents,
      render: (i) => <span className="text-[12px] font-semibold tabular-nums">{fmtAmount(i.totalCents, i.currency)}</span>,
    },
    {
      key: "tax",
      header: "Of which tax",
      align: "right",
      hideOnMobile: true,
      sortValue: (i) => i.taxCents,
      render: (i) => <span className={`text-[11px] tabular-nums ${muted}`}>{i.taxCents ? fmtAmount(i.taxCents, i.currency) : ""}</span>,
    },
    {
      key: "reason",
      header: "For",
      hideOnMobile: true,
      render: (i) => (
        <span className={`text-[11px] ${muted}`}>
          {i.reason === "subscription_create" ? "First payment" : i.reason === "subscription_cycle" ? "Renewal" : i.reason === "subscription_update" ? "Plan change" : i.reason ? words(i.reason) : ""}
        </span>
      ),
    },
    {
      key: "date",
      header: "Date",
      align: "right",
      sortValue: (i) => i.createdAt,
      render: (i) => <span className={`text-[11px] ${muted}`}>{fmtDate(i.createdAt)}</span>,
    },
    {
      key: "open",
      header: "",
      align: "right",
      render: (i) => (i.url ? <StripeIcon url={i.url} label="Open the invoice" /> : null),
    },
  ];

  if (billing.mode === "off") {
    return (
      <Panel>
        <EmptyState
          icon={<CreditCard size={20} />}
          title="Stripe is not connected"
          detail="The website has no Stripe key, so there is nothing to show. Add STRIPE_SECRET_KEY on Cloudflare."
        />
      </Panel>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {billing.mode === "test" && (
        <div className="flex items-start gap-2.5 rounded-xl bg-amber-500/[0.07] px-4 py-3 ring-1 ring-amber-500/20">
          <Info size={15} className="mt-px shrink-0 text-amber-600 dark:text-amber-400" />
          <p className="text-[12px] leading-relaxed">
            <span className="font-bold">Stripe is in test mode.</span>{" "}
            <span className={muted}>
              Everything below is test data. Upgrades go through with Stripe&apos;s test card and nobody is charged. Switch
              the website to the live key before launch.
            </span>
          </p>
        </div>
      )}

      {billing.mismatches.length > 0 && (
        <Panel className="ring-red-500/30 dark:ring-red-500/30">
          <PanelHeader
            title={`${billing.mismatches.length} account${billing.mismatches.length === 1 ? " does" : "s do"} not match Stripe`}
            subtitle="The plan here and the subscription in Stripe disagree. Usually a missed webhook. Check the account in Stripe, then fix the plan."
          />
          <ul className="divide-y divide-[var(--color-border-subtle)] dark:divide-[var(--color-border-dark-subtle)]">
            {billing.mismatches.map((m) => (
              <li key={`${m.userId}-${m.detail}`} className="flex items-start gap-2.5 px-4 py-2.5">
                <CircleAlert size={14} className="mt-0.5 shrink-0 text-red-500" />
                <div className="min-w-0 flex-1">
                  <Link href={href(`/users?user=${m.userId}`)} className="block truncate text-[12px] font-semibold hover:underline">
                    {m.email}
                  </Link>
                  <p className={`text-[11px] ${muted}`}>{m.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile
          label="Monthly revenue"
          value={fmtAmount(billing.mrrCents, billing.currency)}
          hint={`${fmtNum(live.length)} subscription${live.length === 1 ? "" : "s"}, before tax`}
          tone={billing.mrrCents ? "brand" : "neutral"}
        />
        <StatTile label="Paying accounts" value={fmtNum(paying)} hint={`${fmtNum(users.length - paying)} on Free`} />
        <StatTile
          label="Collected, 30 days"
          value={fmtAmount(collected30, billing.currency)}
          hint={tax30 ? `${fmtAmount(tax30, billing.currency)} of it tax` : "Paid invoices"}
        />
        <StatTile
          label="Ending"
          value={fmtNum(ending)}
          hint="Cancelled, still in their paid month"
          tone={ending ? "danger" : "neutral"}
        />
        <StatTile
          label="Payment failing"
          value={fmtNum(pastDue)}
          hint="Past due, Stripe is retrying"
          tone={pastDue ? "danger" : "neutral"}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <PanelHeader title="Plans" subtitle="Accounts on each plan here, and live subscriptions in Stripe" />
          <div className="p-4">
            <ShareBar
              segments={planRows
                .filter((r) => r.accounts > 0)
                .map((r) => ({ label: r.plan.name, value: r.accounts, color: PLAN_COLORS[r.plan.id] }))}
            />
            <div className="overflow-x-auto">
              <table className="mt-4 w-full min-w-[420px] text-left">
                <thead>
                  <tr className={`text-[10px] font-bold uppercase tracking-[0.06em] ${muted}`}>
                    <th className="pb-2 font-bold">Plan</th>
                    <th className="pb-2 text-right font-bold">Accounts</th>
                    <th className="pb-2 text-right font-bold">In Stripe</th>
                    <th className="pb-2 text-right font-bold">Price</th>
                    <th className="pb-2 text-right font-bold">A month</th>
                  </tr>
                </thead>
                <tbody>
                  {planRows.map((r) => (
                    <tr key={r.plan.id} className="border-t border-[var(--color-border-subtle)] dark:border-[var(--color-border-dark-subtle)]">
                      <td className="py-2">
                        <span className="flex items-center gap-2 text-[13px] font-medium">
                          <span className={`h-2.5 w-2.5 rounded-[3px] ${PLAN_COLORS[r.plan.id]}`} />
                          {r.plan.name}
                        </span>
                      </td>
                      <td className="py-2 text-right text-[13px] tabular-nums">{fmtNum(r.accounts)}</td>
                      <td className={`py-2 text-right text-[13px] tabular-nums ${r.plan.id !== "free" && r.subs !== r.accounts ? "font-bold text-red-600 dark:text-red-400" : ""}`}>
                        {r.plan.id === "free" ? "" : fmtNum(r.subs)}
                      </td>
                      <td className={`py-2 text-right text-[13px] tabular-nums ${muted}`}>{r.plan.price ? `$${r.plan.price}` : "Free"}</td>
                      <td className="py-2 text-right text-[13px] font-semibold tabular-nums">
                        {r.mrr ? fmtAmount(r.mrr, billing.currency) : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Panel>

        <Panel className="flex flex-col">
          <PanelHeader title="In Stripe" subtitle="Refunds, disputes, tax and payouts are done there" />
          <div className="flex flex-col gap-0.5 p-3">
            {[
              { label: "Payments", path: "/payments" },
              { label: "Subscriptions", path: "/subscriptions" },
              { label: "Customers", path: "/customers" },
              { label: "Invoices", path: "/invoices" },
              { label: "Refunds and disputes", path: "/disputes" },
              { label: "Tax", path: "/tax" },
              { label: "Payouts", path: "/payouts" },
              { label: "Webhook deliveries", path: "/webhooks" },
            ].map((l) => (
              <a
                key={l.label}
                href={`${stripe}${l.path}`}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-center justify-between rounded-lg px-2.5 py-2 text-[12px] font-medium transition-colors hover:bg-black/[0.04] dark:hover:bg-white/5"
              >
                {l.label}
                <ExternalLink size={12} className="opacity-30 transition-opacity group-hover:opacity-70" />
              </a>
            ))}
          </div>
        </Panel>
      </div>

      <Panel>
        <PanelHeader title="Subscriptions" subtitle={`Newest ${billing.subscriptions.length >= 100 ? "100" : "first"}, every status, straight from Stripe`} />
        <DataTable
          rows={billing.subscriptions}
          columns={subColumns}
          rowKey={(s) => s.id}
          initialSort={{ key: "started", dir: "desc" }}
          pageSize={15}
          dense
          empty={<EmptyState icon={<CreditCard size={18} />} title="No subscriptions yet" detail="They appear here the moment someone upgrades." />}
        />
      </Panel>

      <Panel>
        <PanelHeader title="Invoices" subtitle="The latest 40, tax included" />
        <DataTable
          rows={billing.invoices}
          columns={invoiceColumns}
          rowKey={(i) => i.id}
          initialSort={{ key: "date", dir: "desc" }}
          pageSize={15}
          dense
          empty={<EmptyState icon={<FileText size={18} />} title="No invoices yet" detail="Stripe makes one for every payment." />}
        />
      </Panel>
    </div>
  );
}

function StripeIcon({ url, label = "Open in Stripe" }: { url: string; label?: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      title={label}
      onClick={(e) => e.stopPropagation()}
      className="ml-auto flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-black/5 hover:text-[var(--color-ink)] dark:hover:bg-white/10 dark:hover:text-white"
    >
      <ExternalLink size={13} />
    </a>
  );
}
