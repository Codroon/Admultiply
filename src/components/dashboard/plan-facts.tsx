import type { Plan } from "@/lib/plans";

/* What a plan gives, as a label and its value. On the plans screen and beside
   the payment form, so what someone chose and what they pay for read the same.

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

export function PlanFacts({ plan, className = "" }: { plan: Plan; className?: string }) {
  return (
    <dl className={`border-t border-black/[0.08] dark:border-white/[0.08] ${className}`}>
      {rowsOf(plan).map(([label, value]) => (
        <div
          key={label}
          className="flex items-baseline justify-between gap-3 border-b border-black/[0.08] py-2.5 text-[13px] dark:border-white/[0.08]"
        >
          <dt className="text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
            {label}
          </dt>
          <dd className="whitespace-nowrap text-right font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PlanPrice({ plan }: { plan: Plan }) {
  return (
    <p className="flex items-baseline gap-1">
      <span className="font-[family-name:var(--font-display)] text-[2.5rem] font-medium leading-none tracking-[-0.03em]">
        ${plan.price}
      </span>
      <span className="text-sm text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
        /mo
      </span>
    </p>
  );
}
