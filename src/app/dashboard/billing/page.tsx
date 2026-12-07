"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowUpRight, Check, ExternalLink, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { PLANS, TOKEN_RULE, getPlan, upgradeCta, type Plan } from "@/lib/plans";
import { PricingFaq } from "@/components/dashboard/pricing-faq";
import { useDashboard } from "@/components/dashboard/dashboard-provider";

const UNREACHABLE = "We couldn't reach AdMultiply. Check your connection and try again.";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/* A fixed locale and time zone, so the server and the browser write the same
   date. With the browser's own, a subscriber's renewal date was "Jan 6, 2027"
   on the server and "6 Jan 2027" in a UK browser, and React threw the page's
   first render away over the difference. */
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

/* Ask one of our own billing routes for an address on Stripe, and go there.
   Returns a sentence when it could not, and never returns when it could,
   because by then the browser is leaving the page. */
async function goToStripe(path: string, body?: unknown): Promise<string> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    const answer = await res.json().catch(() => null);
    if (!res.ok || !answer?.url) {
      return answer?.error ?? "We could not open that. Please try again.";
    }
    window.location.assign(answer.url as string);
    // Hold the button in its busy state until the page actually changes.
    await wait(10000);
    return "";
  } catch {
    return UNREACHABLE;
  }
}

export default function BillingPage() {
  const { plan, tokens, setPlan, demo, billing, refreshAccount } = useDashboard();
  const toast = useToast();
  const current = getPlan(plan);
  const used = Math.max(0, current.tokens - tokens);
  const cta = upgradeCta(plan);
  /* Which button is waiting on Stripe: a plan id, or "portal". */
  const [busy, setBusy] = useState<string | null>(null);

  /* Coming back from Stripe.
   *
   * Stripe returns the customer here the moment they pay, and tells our
   * server about the payment separately, usually a second or two later. So
   * arriving back is not proof of anything and changes nothing by itself:
   * this only asks the server, a few times, whether the plan has changed
   * yet, and says so when it has.
   *
   * Read from the address bar rather than through useSearchParams, which
   * would put the whole page behind a Suspense boundary for one toast.
   */
  const planAtArrival = useRef(plan);
  useEffect(() => {
    const outcome = new URLSearchParams(window.location.search).get("checkout");
    if (!outcome) return;
    // Clear it, so a refresh does not announce the same payment again.
    window.history.replaceState(null, "", window.location.pathname);

    if (outcome === "cancelled") {
      toast("Checkout cancelled. Nothing was charged.", "info");
      return;
    }

    let left = false;
    (async () => {
      for (let i = 0; i < 12 && !left; i++) {
        const now = await refreshAccount();
        if (now && now !== planAtArrival.current) {
          toast(`You are now on ${getPlan(now).name}`);
          return;
        }
        await wait(1500);
      }
      if (!left) toast("Payment received. Your plan will update in a moment.", "info");
    })();
    return () => {
      left = true;
    };
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openPortal = async () => {
    setBusy("portal");
    const problem = await goToStripe("/api/billing/portal");
    if (problem) toast(problem, "error");
    setBusy(null);
  };

  const pick = async (p: Plan) => {
    // Nobody signed in: the plan is pretend and switching it is instant.
    if (demo) {
      setPlan(p.id);
      return;
    }
    setBusy(p.id);
    const problem = await goToStripe("/api/billing/checkout", { plan: p.id });
    if (problem) toast(problem, "error");
    setBusy(null);
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="display-xs">Billing &amp; Plan</h1>
        <p className="mt-1 text-sm text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
          {TOKEN_RULE}. Downloads are unlocked by your plan, never by tokens.
        </p>
      </div>

      {/* Current plan + usage */}
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold">{current.name} plan</h2>
              <Badge tone="brand">${current.price}/mo</Badge>
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] ring-1 ${
                  billing.endsAtPeriodEnd
                    ? "text-amber-600 ring-amber-500/30 dark:text-amber-400"
                    : "text-emerald-600 ring-emerald-500/30 dark:text-emerald-400"
                }`}
              >
                {billing.endsAtPeriodEnd ? "Ending" : "Active"}
              </span>
            </div>
            <p className="mt-1 text-xs text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
              {used} of {current.tokens} tokens used this cycle
              {billing.subscribed && billing.periodEnd
                ? billing.endsAtPeriodEnd
                  ? `. Your plan ends on ${day(billing.periodEnd)}`
                  : `. Renews on ${day(billing.periodEnd)}`
                : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {cta && (
              <Button
                onClick={() =>
                  document
                    .getElementById("plans")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
              >
                {cta}
                <ArrowUpRight size={14} />
              </Button>
            )}
            {/* Only with a subscription behind the plan. Stripe's portal is
                where the card, the invoices and cancelling live, and without
                a subscription it has nothing to show. */}
            {billing.subscribed && (
              <Button
                variant="secondary"
                loading={busy === "portal"}
                disabled={busy !== null}
                onClick={openPortal}
              >
                Manage billing
                <ExternalLink size={13} />
              </Button>
            )}
          </div>
        </div>
        {/* Usage meter */}
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-black/5 dark:bg-white/10">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${Math.min(100, (used / current.tokens) * 100)}%` }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
            className="h-full rounded-full bg-gradient-to-r from-brand-400 to-brand-600"
          />
        </div>
      </Card>

      {/* Plans, #plans is the target of every "Get more" / upgrade CTA */}
      <div id="plans" className="scroll-mt-24">
        <h2 className="mb-3 text-base font-bold">Choose the right plan for you</h2>
        {/* Every tier gets its own card. Free and Plus used to share one,
            behind a segmented toggle, which reads as a monthly/yearly switch
            because that is what a toggle inside a pricing card means
            everywhere else. It also buried Plus, which is the tier the whole
            product points at: captions, HD downloads and re-cuts all say
            "upgrade to Plus". Six cards sit three by two without it. */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {PLANS.map((p) => (
            <PlanCard key={p.id} plan={p} />
          ))}
        </div>
        <p className="mt-4 text-center text-[11px] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
          {demo
            ? "Plan changes here are simulated for the demo."
            : "Payments are handled by Stripe. Cancel any time from Manage billing."}
        </p>
      </div>

      {/* Under the grid, where the questions actually occur to someone. */}
      <PricingFaq />
    </div>
  );

  function PlanCard({ plan: p }: { plan: Plan }) {
    const isCurrent = p.id === current.id;
    /* Free cannot be bought, so for an account its card has nothing to
       start. With a subscription the way back to Free is to cancel, which
       happens in Stripe's portal; without one the account is already there. */
    const viaPortal = !demo && p.price === 0 && billing.subscribed && !isCurrent;
    return (
      <Card className="relative flex flex-col p-5">
        {/* The highlight is its own layer. As a class on Card it lost to
            Card's own dark ring and dark:shadow-none, so in the dark
            workspace the most popular plan looked like every other one. */}
        {p.highlighted && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-2xl shadow-[0_24px_60px_-24px_rgba(249,115,22,0.5)] ring-2 ring-inset ring-brand-500"
          />
        )}
        {p.badge && (
          <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-brand-500 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
            {p.badge}
          </span>
        )}
        <PlanBody
          p={p}
          isCurrent={isCurrent}
          label={viaPortal ? "Manage billing" : p.cta}
          quiet={viaPortal}
          loading={busy === p.id || (viaPortal && busy === "portal")}
          disabled={busy !== null || (!demo && p.price === 0 && !viaPortal)}
          onPick={() => (viaPortal ? openPortal() : pick(p))}
        />
      </Card>
    );
  }
}

function PlanBody({
  p,
  isCurrent,
  label,
  quiet,
  loading,
  disabled,
  onPick,
}: {
  p: Plan;
  isCurrent: boolean;
  label: string;
  quiet: boolean;
  loading: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  return (
    <div className="mt-3 flex flex-1 flex-col">
      {/* The cards showed a price and never said which plan it was for. You
          could only work it out from the button. */}
      <p className="text-sm font-bold">{p.name}</p>
      <div className="mt-0.5 flex items-baseline gap-1">
        <span className="text-3xl font-bold tracking-tight">${p.price}</span>
        <span className="text-xs text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
          /mo
        </span>
      </div>
      {p.blurb && (
        <p className="mt-0.5 text-xs font-medium text-brand-600 dark:text-brand-400">
          {p.blurb}
        </p>
      )}
      <ul className="mt-3 flex-1 space-y-1.5">
        {p.features.map((f) => (
          <li key={f} className="flex items-start gap-2 text-xs">
            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand-500/10 text-brand-500">
              <Check size={10} strokeWidth={3} />
            </span>
            {f}
          </li>
        ))}
        {/* Limits, not benefits: no tick, and heavier, so "Low-res videos"
            is read as the thing Free holds back. */}
        {p.limits?.map((l) => (
          <li key={l} className="flex items-start gap-2 text-xs font-semibold">
            <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-black/10 dark:bg-white/15">
              <Minus size={10} strokeWidth={3} />
            </span>
            {l}
          </li>
        ))}
      </ul>
      <Button
        variant={isCurrent || quiet ? "secondary" : "primary"}
        size="md"
        className="mt-4 w-full"
        loading={loading}
        disabled={isCurrent || disabled}
        onClick={onPick}
      >
        {isCurrent ? "Current plan" : label}
      </Button>
    </div>
  );
}
