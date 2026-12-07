"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink, ReceiptText } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { day } from "@/lib/dates";
import { UNREACHABLE } from "@/lib/go-to-stripe";
import { useDashboard } from "../dashboard-provider";
import { Quiet, SectionHead } from "./frame";

type Invoice = {
  id: string;
  number: string | null;
  date: string;
  total: number;
  currency: string;
  status: string;
  url: string | null;
  pdf: string | null;
};

type Loaded =
  | { state: "loading" }
  | { state: "ready"; invoices: Invoice[] }
  | { state: "failed"; message: string };

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const edge = "border-black/[0.08] dark:border-white/[0.08]";
const link =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium transition-colors hover:bg-black/[0.05] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:hover:bg-white/[0.07]";

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  paid: { label: "Paid", tone: "success" },
  open: { label: "Due", tone: "warning" },
  uncollectible: { label: "Unpaid", tone: "danger" },
  void: { label: "Void", tone: "neutral" },
};

/* A fixed locale, so an amount is written the same way for everyone. Stripe
   keeps money in the currency's smallest unit; every currency we charge in
   has a hundred of them to one. */
const money = (total: number, currency: string) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(total / 100);

/* Every invoice Stripe has raised for this account, with the links to see
   one or keep a copy. Stripe is where they live, so they are asked for each
   time the screen opens and nothing is stored here. */
export function Invoices() {
  const { demo } = useDashboard();
  // With nobody signed in there is no customer to have invoices.
  const [loaded, setLoaded] = useState<Loaded>(
    demo ? { state: "ready", invoices: [] } : { state: "loading" }
  );

  useEffect(() => {
    if (demo) return;
    let gone = false;
    fetch("/api/billing/invoices", { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (gone) return;
        if (!res.ok || !body?.ok) {
          setLoaded({
            state: "failed",
            message: body?.error ?? "We could not load your invoices. Please try again.",
          });
          return;
        }
        setLoaded({ state: "ready", invoices: body.invoices as Invoice[] });
      })
      .catch(() => {
        if (!gone) setLoaded({ state: "failed", message: UNREACHABLE });
      });
    return () => {
      gone = true;
    };
  }, [demo]);

  return (
    <div className="flex flex-col gap-6">
      <SectionHead title="Invoices" />

      <Card className="overflow-hidden">
        {loaded.state === "loading" && (
          <div className="flex flex-col gap-3 p-5" aria-label="Loading invoices">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        )}

        {loaded.state === "failed" && (
          <Quiet icon={<ReceiptText size={20} />}>{loaded.message}</Quiet>
        )}

        {loaded.state === "ready" && loaded.invoices.length === 0 && (
          <Quiet icon={<ReceiptText size={20} />}>No invoices yet</Quiet>
        )}

        {loaded.state === "ready" && loaded.invoices.length > 0 && (
          <ul>
            {loaded.invoices.map((inv, i) => {
              const status = STATUS[inv.status] ?? { label: inv.status, tone: "neutral" as const };
              return (
                <li
                  key={inv.id}
                  className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 sm:px-5 ${
                    i > 0 ? `border-t ${edge}` : ""
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{day(inv.date)}</p>
                    {inv.number && (
                      <p className={`mt-0.5 truncate font-mono text-[11px] ${muted}`}>{inv.number}</p>
                    )}
                  </div>
                  <p className="text-sm font-medium tabular-nums">
                    {money(inv.total, inv.currency)}
                  </p>
                  <Badge tone={status.tone}>{status.label}</Badge>
                  <div className="flex items-center gap-0.5">
                    {inv.url && (
                      <a href={inv.url} target="_blank" rel="noopener noreferrer" className={link}>
                        View
                        <ExternalLink size={13} />
                      </a>
                    )}
                    {inv.pdf && (
                      <a
                        href={inv.pdf}
                        rel="noopener noreferrer"
                        aria-label={`Download invoice ${inv.number ?? ""} as a PDF`}
                        className={link}
                      >
                        PDF
                        <Download size={13} />
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
