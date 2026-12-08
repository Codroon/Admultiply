"use client";

import type { ReactNode } from "react";
import { Check, Minus } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { PLANS, TOKEN_RULE, type Plan } from "@/lib/plans";
import { MAX_REFINES } from "@/lib/refine";
import { signupFor } from "@/lib/site";

/* Every plan side by side.

   The top row stays on screen while the table scrolls under it, so the plan,
   its price and its button are in view at whichever row made the visitor's
   mind up. The recommended plan's column is tinted from top to bottom.

   It is short because it is true. Each row is something the product does
   differently from one plan to the next, or a limit that applies to all of
   them, and each one was checked against the code: tokens and prices come
   from lib/plans, quality and the watermark are enforced by the pipeline
   from the plan on the account, captions and re-cuts are switched on by the
   same flag as HD downloads, and the limit on re-cuts is MAX_REFINES. There
   is no row here that exists to make the table longer.

   On a screen too narrow for seven columns the table scrolls sideways and
   the row names stay put on the left. The box it scrolls in is `relative`
   for a reason: the ticks carry a hidden word for screen readers, those are
   absolutely placed, and without a positioned box to belong to they sit out
   past the edge of a phone and make the whole page scroll sideways. */

const yes = (
  <>
    <Check size={17} strokeWidth={2.5} className="text-brand-500" />
    <span className="sr-only">Yes</span>
  </>
);
const no = (
  <>
    <Minus size={16} className="opacity-35" />
    <span className="sr-only">No</span>
  </>
);

/* Rounded down to the cent, which is how the plans state it themselves. */
const perVideo = (p: Plan) =>
  p.price === 0 ? "$0" : `$${(Math.floor((p.price / p.tokens) * 100) / 100).toFixed(2)}`;

const ROWS: { name: string; note?: string; cell: (p: Plan) => ReactNode }[] = [
  { name: "Video tokens / month", cell: (p) => p.tokens },
  { name: "Repurposed micro videos / month", cell: (p) => p.tokens * 3 },
  { name: "Per video repurposed", cell: perVideo },
  { name: "Video length", cell: () => "Up to 90 seconds" },
  { name: "Video quality", cell: (p) => (p.hd ? "Hi-res" : "Low-res") },
  { name: "No watermark", cell: (p) => (p.hd ? yes : no) },
  {
    name: "Captions",
    note: "Word synced captions burned into each cut",
    cell: (p) => (p.hd ? yes : no),
  },
  {
    name: "Re-cuts",
    note: "Tell us what to change and we'll re-cut it",
    cell: (p) => (p.hd ? `${MAX_REFINES} per variation` : no),
  },
];

const line = "border-black/[0.08] dark:border-white/[0.08]";
const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const tint = "bg-brand-500/[0.07] dark:bg-brand-500/[0.12]";
// The colour under a cell that stays put, so rows do not show through it.
const solid = "bg-white dark:bg-[var(--color-surface-dark-card)]";
/* The site bar floats, so the header pins a little below the top of the
   window, and the rows it has passed would show again in the strip above
   it. Each header cell carries a block of the page colour over that strip.
   Until the header pins, the block is above the table, where the table's
   rounded box clips it away. */
const cover =
  "xl:before:absolute xl:before:inset-x-0 xl:before:bottom-full xl:before:h-[4.75rem] xl:before:bg-canvas dark:xl:before:bg-canvas-dark";

export function ComparePlans() {
  return (
    <section id="compare" className="scroll-mt-24 px-4 pb-20 sm:px-6 lg:pb-28">
      <div className="mx-auto max-w-[1240px]">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="headline">Compare plans</h2>
          <p className={`mt-4 text-base sm:text-lg ${muted}`}>
            {TOKEN_RULE}. Downloads are unlocked by your plan, never by tokens.
          </p>
        </div>

        <div
          className={`relative mt-10 overflow-x-auto rounded-xl ring-1 ring-black/[0.08] dark:ring-white/[0.08] sm:mt-14 xl:overflow-clip ${solid}`}
        >
          <table className="w-full min-w-[1000px] table-fixed border-separate border-spacing-0 text-left text-sm">
            <colgroup>
              <col className="w-[19%]" />
              {PLANS.map((p) => (
                <col key={p.id} />
              ))}
            </colgroup>

            <thead>
              <tr>
                <th
                  scope="col"
                  className={`sticky left-0 z-30 border-b px-5 py-5 align-bottom xl:top-[4.75rem] ${line} ${solid} ${cover}`}
                >
                  <span className="sr-only">Feature</span>
                </th>
                {PLANS.map((p) => (
                  <th
                    key={p.id}
                    scope="col"
                    className={`relative z-20 border-b px-3 pb-5 pt-6 align-top font-normal xl:sticky xl:top-[4.75rem] ${line} ${solid} ${cover}`}
                  >
                    {/* The tint sits over the solid colour, on a layer of its
                        own, so the header stays opaque while it is pinned. */}
                    {p.highlighted && <span aria-hidden className={`absolute inset-0 ${tint}`} />}
                    <span className="relative flex h-full flex-col">
                      <span className="font-[family-name:var(--font-display)] text-lg font-medium tracking-[-0.02em]">
                        {p.name}
                      </span>
                      <span className="mt-1 flex min-h-5 items-center">
                        {p.badge && (
                          <span className="label-caps rounded-[5px] bg-brand-500 px-1.5 py-px text-white">
                            {p.badge}
                          </span>
                        )}
                      </span>
                      <span className="mt-2 flex items-baseline gap-1">
                        <span className="text-xl font-semibold tracking-tight">${p.price}</span>
                        <span className={`text-xs ${muted}`}>/ month</span>
                      </span>
                      <a
                        href={signupFor(p.price)}
                        className={buttonClass({
                          variant: p.highlighted ? "primary" : "dark",
                          size: "sm",
                          className: "mt-4 w-full px-1",
                        })}
                      >
                        {p.cta}
                      </a>
                    </span>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody>
              {ROWS.map((row, r) => {
                const last = r === ROWS.length - 1;
                return (
                  <tr key={row.name}>
                    <th
                      scope="row"
                      className={`sticky left-0 z-10 px-5 py-4 align-middle font-medium ${solid} ${
                        last ? "" : `border-b ${line}`
                      }`}
                    >
                      {row.name}
                      {row.note && (
                        <span className={`mt-0.5 block text-xs font-normal ${muted}`}>{row.note}</span>
                      )}
                    </th>
                    {PLANS.map((p) => (
                      <td
                        key={p.id}
                        className={`px-3 py-4 align-middle ${p.highlighted ? tint : ""} ${
                          last ? "" : `border-b ${line}`
                        }`}
                      >
                        {row.cell(p)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
