"use client";

import { useState } from "react";
import { ArrowUpRight, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Meter } from "@/components/ui/meter";
import { useToast } from "@/components/ui/toast";
import { day } from "@/lib/dates";
import { goToStripe } from "@/lib/go-to-stripe";
import { TOKEN_RULE, getPlan, upgradeCta } from "@/lib/plans";
import { useDashboard } from "../dashboard-provider";
import { SectionHead } from "./frame";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

/* The plan the account is on, how much of this month's tokens are used, and
   the two things that can be done about it: move up, which opens the plans,
   and manage what is already being paid for, which is Stripe's own portal
   (the card, cancelling, moving down). */
export function Subscription() {
  const { plan, tokens, billing, openPlans } = useDashboard();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const current = getPlan(plan);
  // More than the plan gives is possible: free tokens left over come along on
  // the first move to a paid plan. Then what is left says more than what is used.
  const used = Math.max(0, current.tokens - tokens);
  const cta = upgradeCta(plan);

  /* The date the tokens come back. A subscriber's arrive with each payment;
     everyone else's refill a month after the last time they did. */
  const when =
    billing.subscribed && billing.periodEnd
      ? billing.endsAtPeriodEnd
        ? `Your plan ends on ${day(billing.periodEnd)}`
        : `Renews on ${day(billing.periodEnd)}`
      : billing.tokensRefillAt
        ? `Refills on ${day(billing.tokensRefillAt)}`
        : null;

  const openPortal = async () => {
    setBusy(true);
    const problem = await goToStripe("/api/billing/portal");
    if (problem) toast(problem, "error");
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-6">
      <SectionHead
        title="Subscription"
        note={`${TOKEN_RULE}. Downloads are unlocked by your plan, never by tokens.`}
      />

      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{current.name} plan</h2>
              <Badge tone="brand">${current.price}/mo</Badge>
              <Badge tone={billing.endsAtPeriodEnd ? "warning" : "success"}>
                {billing.endsAtPeriodEnd ? "Ending" : "Active"}
              </Badge>
            </div>
            <p className={`mt-1.5 text-[13px] ${muted}`}>
              {current.tokens} video tokens / month
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {cta && (
              <Button onClick={openPlans}>
                {cta}
                <ArrowUpRight size={14} />
              </Button>
            )}
            {/* Only with a subscription behind the plan. Stripe's portal is
                where the card, the invoices and cancelling live, and without
                a subscription it has nothing to show. */}
            {billing.subscribed && (
              <Button variant="secondary" loading={busy} onClick={openPortal}>
                Manage billing
                <ExternalLink size={13} />
              </Button>
            )}
          </div>
        </div>

        <Meter value={used} max={current.tokens} label="Tokens used" className="mt-6" />
        <p className={`mt-2.5 text-xs ${muted}`}>
          {tokens > current.tokens
            ? `${tokens} tokens left this cycle`
            : `${used} of ${current.tokens} tokens used this cycle`}
          {when ? `. ${when}` : ""}
        </p>
      </Card>

      {billing.subscribed && (
        <p className={`text-xs ${muted}`}>
          Payments are handled by Stripe. Cancel any time from Manage billing.
        </p>
      )}
    </div>
  );
}
