"use client";

import { useEffect, useState } from "react";
import { History } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { day } from "@/lib/dates";
import { UNREACHABLE } from "@/lib/go-to-stripe";
import { useDashboard } from "../dashboard-provider";
import { Quiet, SectionHead } from "./frame";

type TokenEvent = {
  id: string;
  delta: number;
  balance: number;
  reason: string;
  date: string;
};

type Loaded =
  | { state: "loading" }
  | { state: "ready"; events: TokenEvent[] }
  | { state: "failed"; message: string };

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const edge = "border-black/[0.08] dark:border-white/[0.08]";

/* Why a balance moved, in the customer's words. The database records the
   reason as one of these seven; see supabase/migrations/0004_admin.sql. */
const REASON: Record<string, string> = {
  signup: "Welcome tokens",
  opening_balance: "Starting balance",
  monthly_grant: "Monthly tokens",
  job_reserve: "Video upload",
  job_refund: "Token returned",
  plan_change: "Plan change",
  admin_adjust: "Adjusted by AdMultiply",
};

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/* Every token added to the account and every one spent, newest first, with
   the balance after each. */
export function TokenHistory() {
  const { demo, tokens } = useDashboard();
  // With nobody signed in there is no account to have a history.
  const [loaded, setLoaded] = useState<Loaded>(
    demo ? { state: "ready", events: [] } : { state: "loading" }
  );

  useEffect(() => {
    if (demo) return;
    let gone = false;
    fetch("/api/account/tokens", { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (gone) return;
        if (!res.ok || !body?.ok) {
          setLoaded({
            state: "failed",
            message: body?.error ?? "We could not load your token history. Please try again.",
          });
          return;
        }
        setLoaded({ state: "ready", events: body.events as TokenEvent[] });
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
      <SectionHead
        title="Token history"
        note={`${tokens} ${tokens === 1 ? "token" : "tokens"} left`}
      />

      <Card className="overflow-hidden">
        {loaded.state === "loading" && (
          <div className="flex flex-col gap-3 p-5" aria-label="Loading token history">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        )}

        {loaded.state === "failed" && <Quiet icon={<History size={20} />}>{loaded.message}</Quiet>}

        {loaded.state === "ready" && loaded.events.length === 0 && (
          <Quiet icon={<History size={20} />}>No token activity yet</Quiet>
        )}

        {loaded.state === "ready" && loaded.events.length > 0 && (
          <table className="w-full text-sm">
            <thead>
              <tr className={`label-caps text-left ${muted}`}>
                <th scope="col" className="px-4 py-3 font-medium sm:px-5">
                  Activity
                </th>
                <th scope="col" className="hidden px-4 py-3 font-medium sm:table-cell">
                  Date
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Tokens
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium sm:px-5">
                  Balance
                </th>
              </tr>
            </thead>
            <tbody>
              {loaded.events.map((e) => (
                <tr key={e.id} className={`border-t ${edge}`}>
                  <td className="px-4 py-3 sm:px-5">
                    <span className="font-medium">{REASON[e.reason] ?? "Tokens changed"}</span>
                    {/* On a phone the date sits under the name, to leave
                        the two numbers room. */}
                    <span className={`mt-0.5 block text-xs sm:hidden ${muted}`}>{day(e.date)}</span>
                  </td>
                  <td className={`hidden whitespace-nowrap px-4 py-3 sm:table-cell ${muted}`}>
                    {day(e.date)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-4 py-3 text-right font-medium tabular-nums ${
                      e.delta > 0 ? "text-emerald-600 dark:text-emerald-400" : ""
                    }`}
                  >
                    {signed(e.delta)}
                  </td>
                  <td className={`whitespace-nowrap px-4 py-3 text-right tabular-nums sm:px-5 ${muted}`}>
                    {e.balance}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
