"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/components/ui/toast";
import { goToStripe } from "@/lib/go-to-stripe";
import { PLANS, TOKEN_RULE, getPlan, type Plan } from "@/lib/plans";
import { useDashboard } from "./dashboard-provider";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

/* What a plan gives, as a label and its value.

   The same facts the price cards on the site list as sentences, read from
   the same place (src/lib/plans.ts), so the two cannot disagree. The cost
   per video is the one figure that is written out there and not worked out,
   because the published figure is the one to show. */
function rowsOf(p: Plan): [string, string][] {
  const perVideo = p.features
    .map((f) => f.match(/^(\$[\d.]+) per video repurposed$/)?.[1])
    .find(Boolean);
  return [
    ["Video tokens", `${p.tokens} / month`],
    ["Repurposed micro videos", `${p.tokens * 3} / month`],
    ["Video quality", p.hd ? "Hi-res" : "Low-res"],
    ["Watermark", p.hd ? "None" : "AdMultiply watermark"],
    ...(perVideo ? ([["Per video repurposed", perVideo]] as [string, string][]) : []),
  ];
}

/* How wide a card is, by how many there are, so a short list sits centred
   and a long one fills the row without a single card left over on its own.
   Written out in full because Tailwind only finds classes it can read. */
const WIDTH: Record<number, string> = {
  1: "w-full max-w-[380px]",
  2: "w-full sm:w-[calc(50%-0.5rem)] sm:max-w-[380px]",
  3: "w-full sm:w-[calc(50%-0.5rem)] lg:w-[calc(33.333%-0.67rem)] lg:max-w-[380px]",
  4: "w-full sm:w-[calc(50%-0.5rem)] xl:w-[calc(25%-0.75rem)]",
  5: "w-full sm:w-[calc(50%-0.5rem)] lg:w-[calc(33.333%-0.67rem)] 2xl:w-[calc(20%-0.8rem)]",
};
const ROOM: Record<number, string> = {
  1: "max-w-[1180px]",
  2: "max-w-[1180px]",
  3: "max-w-[1180px]",
  4: "max-w-[1320px]",
  5: "max-w-[1180px] 2xl:max-w-[1480px]",
};

export function PlansOverlay() {
  const { plansOpen } = useDashboard();
  return plansOpen ? <Plans /> : null;
}

/* The plans, over the whole screen.

   Opened by anything that leads to more tokens or a bigger plan: Upgrade in
   the profile menu, the token count, "Get more" on the upload box, the
   paywall on a hi res download. It covers whatever page is open and gives
   it back untouched when closed, so an upload in progress is not lost by
   looking at prices.

   Only the plans above the customer's own are shown. Moving down or
   cancelling is done in Stripe's portal, from Subscription in Settings. */
function Plans() {
  const { plan, demo, setPlan, closePlans } = useDashboard();
  const toast = useToast();
  const root = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const current = getPlan(plan);
  const at = PLANS.findIndex((p) => p.id === current.id);
  const shown = PLANS.slice(at + 1);
  /* One orange button: the plan the page already marks out, or the next
     step up when that one is behind them. */
  const lead = (shown.find((p) => p.highlighted) ?? shown[0])?.id;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePlans();
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    root.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, [closePlans]);

  const pick = async (p: Plan) => {
    // Nobody signed in: the plan is pretend and switching it is instant.
    if (demo) {
      setPlan(p.id);
      closePlans();
      return;
    }
    setBusy(p.id);
    const problem = await goToStripe("/api/billing/checkout", { plan: p.id });
    if (problem) toast(problem, "error");
    setBusy(null);
  };

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-labelledby="plans-title"
      tabIndex={-1}
      className="fixed inset-0 z-[75] animate-[fade-in_0.18s_ease-out] overflow-y-auto overscroll-contain bg-[var(--color-canvas)] outline-none dark:bg-[var(--color-canvas-dark)]"
    >
      <button
        type="button"
        onClick={closePlans}
        aria-label="Close"
        className="fixed right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-lg bg-white text-[var(--color-ink)] ring-1 ring-black/[0.08] transition-colors hover:bg-black/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 dark:bg-[var(--color-surface-dark-card)] dark:text-white dark:ring-white/[0.1] dark:hover:bg-white/[0.08] sm:right-5 sm:top-5"
      >
        <X size={18} />
      </button>

      <div className={`mx-auto w-full px-4 pb-16 pt-16 sm:px-8 sm:pt-20 ${ROOM[shown.length] ?? ROOM[3]}`}>
        <header className="mx-auto max-w-xl text-center">
          <p className={`label-caps ${muted}`}>Current plan: {current.name}</p>
          <h2 id="plans-title" className="title mt-3">
            {shown.length ? "Choose the right plan for you" : `${current.name} is our largest plan`}
          </h2>
          <p className={`mt-2 text-sm ${muted}`}>
            {TOKEN_RULE}. Downloads are unlocked by your plan, never by tokens.
          </p>
        </header>

        {shown.length > 0 && (
          <div className="mt-10 flex flex-wrap items-stretch justify-center gap-4">
            {shown.map((p) => (
              <Card
                key={p.id}
                className={`relative flex flex-col p-5 sm:p-6 ${WIDTH[shown.length] ?? WIDTH[3]}`}
              >
                {/* The highlight is its own layer, so the card's own edge
                    does not have to be undone to draw it. */}
                {p.highlighted && (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-inset ring-brand-500"
                  />
                )}
                <div className="flex min-h-6 items-center justify-between gap-2">
                  <h3 className="text-[17px] font-semibold tracking-[-0.01em]">{p.name}</h3>
                  {p.badge && (
                    <span className="label-caps rounded-md bg-brand-500 px-2 py-0.5 text-white">
                      {p.badge}
                    </span>
                  )}
                </div>
                <p className="mt-4 flex items-baseline gap-1">
                  <span className="font-[family-name:var(--font-display)] text-[2.5rem] font-medium leading-none tracking-[-0.03em]">
                    ${p.price}
                  </span>
                  <span className={`text-sm ${muted}`}>/mo</span>
                </p>

                <dl className="mt-6 flex-1 border-t border-black/[0.08] dark:border-white/[0.08]">
                  {rowsOf(p).map(([label, value]) => (
                    <div
                      key={label}
                      className="flex items-baseline justify-between gap-3 border-b border-black/[0.08] py-2.5 text-[13px] dark:border-white/[0.08]"
                    >
                      <dt className={muted}>{label}</dt>
                      <dd className="whitespace-nowrap text-right font-medium">{value}</dd>
                    </div>
                  ))}
                </dl>

                <Button
                  variant={p.id === lead ? "primary" : "dark"}
                  className="mt-6 w-full"
                  loading={busy === p.id}
                  disabled={busy !== null}
                  onClick={() => pick(p)}
                >
                  {p.cta}
                </Button>
              </Card>
            ))}
          </div>
        )}

        <p className={`mt-8 text-center text-xs ${muted}`}>
          {demo
            ? "Plan changes here are simulated for the demo."
            : "Payments are handled by Stripe. Cancel any time from Manage billing."}
        </p>
      </div>
    </div>
  );
}
