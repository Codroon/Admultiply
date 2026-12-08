"use client";

import { Check, Minus } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import type { Plan } from "@/lib/plans";
import { signupFor } from "@/lib/site";

/* One plan.

   Read from the top it is the order a buyer asks in: which plan, how much,
   how many uploads that buys, the button, and then what comes with it. The
   button sits above the list on purpose, so six cards line their buttons up
   in a row whatever the length of the lists under them.

   The card is the dashboard's: a white panel drawn by a hairline, no shadow.
   The recommended plan is the one card with an orange edge and the one
   orange button on the screen. Every other button is the dark one.

   Everything it says comes from lib/plans. The first feature of every plan
   is its tokens, so that line is lifted out to sit under the price and the
   rest follow as the list. */
export function PlanCard({ plan }: { plan: Plan }) {
  const best = Boolean(plan.highlighted);
  const [tokens, ...rest] = plan.features;
  const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

  return (
    <div
      className={`flex flex-col rounded-xl bg-white p-6 dark:bg-[var(--color-surface-dark-card)] sm:p-7 ${
        best
          ? "ring-2 ring-brand-500"
          : "ring-1 ring-black/[0.08] dark:ring-white/[0.08]"
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <h3 className="font-[family-name:var(--font-display)] text-2xl font-medium tracking-[-0.02em]">
          {plan.name}
        </h3>
        {plan.badge && (
          <span className="label-caps rounded-[5px] bg-brand-500 px-1.5 py-0.5 text-white">
            {plan.badge}
          </span>
        )}
      </div>
      {/* Only Free has a line here. The room for it is kept on every card
          once they sit side by side, so the prices stay on one line. */}
      <p className={`mt-1.5 text-sm sm:min-h-5 ${muted}`}>{plan.blurb}</p>

      <p className="mt-6 flex items-baseline gap-2">
        <span className="font-[family-name:var(--font-display)] text-[2.75rem] font-medium leading-none tracking-[-0.04em]">
          ${plan.price}
        </span>
        <span className={`text-base ${muted}`}>/ month</span>
      </p>
      <p className="mt-3 text-sm font-medium">{tokens}</p>

      <a
        href={signupFor(plan.price)}
        className={buttonClass({
          variant: best ? "primary" : "dark",
          size: "lg",
          className: "mt-7 w-full",
        })}
      >
        {plan.cta}
      </a>

      <ul className="mt-7 flex flex-col gap-3 border-t border-black/[0.08] pt-6 text-sm dark:border-white/[0.08]">
        {rest.map((f) => (
          <li key={f} className="flex items-start gap-2.5">
            <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-brand-500 text-white">
              <Check size={11} strokeWidth={3} />
            </span>
            {f}
          </li>
        ))}
        {/* What the plan holds back, said as plainly as what it gives. A
            tick beside "Low-res videos" would file it under benefits, so
            these carry a bar and a heavier weight: it is the line the client
            most wants a free customer to have read. */}
        {plan.limits?.map((l) => (
          <li key={l} className="flex items-start gap-2.5 font-semibold">
            <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-black/10 dark:bg-white/15">
              <Minus size={11} strokeWidth={3} />
            </span>
            {l}
          </li>
        ))}
      </ul>
    </div>
  );
}
