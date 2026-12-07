import type { HTMLAttributes } from "react";

/* A card is drawn by its edge, not by a shadow: a white panel with a hairline
   on the off-white page in light, and a panel one step up from black in dark.
   The corner is 12px so it sits with the 8px buttons and inputs inside it. */
export function Card({
  className = "",
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-xl bg-white ring-1 ring-black/[0.08] dark:bg-[var(--color-surface-dark-card)] dark:ring-white/[0.08] ${className}`}
      {...props}
    />
  );
}
