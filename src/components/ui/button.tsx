"use client";

import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Loader2 } from "lucide-react";

/* One orange button on a screen, for the thing the screen is for. Everything
   else is `dark` (the solid one that flips with the theme), `secondary` (an
   outline) or `ghost` (just the words), so the orange one is never competing
   with a second orange one. */
type Variant = "primary" | "secondary" | "ghost" | "danger" | "dark";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-brand-500 text-white hover:bg-brand-600",
  dark: "bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200",
  secondary:
    "border border-black/15 text-[var(--color-ink)] hover:border-black/30 hover:bg-black/[0.03] dark:border-white/15 dark:text-white dark:hover:border-white/30 dark:hover:bg-white/[0.06]",
  ghost:
    "text-[var(--color-ink-muted)] hover:bg-black/5 hover:text-[var(--color-ink)] dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/10 dark:hover:text-white",
  danger: "bg-red-600 text-white hover:bg-red-700",
};

/* Heights are fixed so a button, an input and a segmented control of the same
   size line up on one row without anyone adjusting padding. The lettering,
   capitals in the mono face, is set by `.btn` in globals.css, with `btn-sm`
   and `btn-lg` for the two other sizes. */
const sizes: Record<Size, string> = {
  sm: "btn-sm h-8 px-3 gap-1.5",
  md: "h-10 px-4 gap-2",
  lg: "btn-lg h-12 px-6 gap-2",
};

const base =
  "btn inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 disabled:cursor-not-allowed disabled:opacity-45";

/* The same look for something that is not a <button>: a link that goes
   somewhere but should read as an action. A button inside a link is not
   valid HTML, so the link wears the classes itself. */
export function buttonClass({
  variant = "primary",
  size = "md",
  className = "",
}: { variant?: Variant; size?: Size; className?: string } = {}) {
  return `${base} ${variants[variant]} ${sizes[size]} ${className}`;
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant = "primary", size = "md", loading, className = "", children, disabled, ...props },
  ref
) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={buttonClass({ variant, size, className })}
      {...props}
    >
      {loading && <Loader2 size={14} className="animate-spin" />}
      {children}
    </button>
  );
});
