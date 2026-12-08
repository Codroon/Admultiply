"use client";

import { Check } from "lucide-react";
import { LogoMark } from "@/components/logo";

/* The three steps of a job as one quiet line under the headline: a number,
   the words, and a hairline to the next. Only the step you are on carries
   colour.

   It is told which step is live and knows nothing else, so the landing page
   can draw the same line without an account behind it. */

const STEPS = [
  { n: 1, label: "Upload your ad", short: "Upload" },
  { n: 2, label: "We cut three versions", short: "We cut" },
  { n: 3, label: "Review and download", short: "Download" },
] as const;

export function FlowSteps({ current }: { current: 1 | 2 | 3 }) {
  return (
    <ol className="flex items-center gap-2 sm:gap-3">
      {STEPS.map((s, i) => {
        const complete = s.n < current;
        const active = s.n === current;
        return (
          <li
            key={s.n}
            aria-current={active ? "step" : undefined}
            className="flex shrink-0 items-center gap-2 sm:gap-3"
          >
            <span className="flex items-center gap-1.5">
              <span
                className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                  active
                    ? "bg-brand-500 text-white"
                    : complete
                      ? "bg-[var(--color-ink)] text-white dark:bg-white dark:text-zinc-900"
                      : "text-[var(--color-ink-muted)] ring-1 ring-inset ring-black/20 dark:text-[var(--color-ink-dark-muted)] dark:ring-white/25"
                }`}
              >
                {complete ? <Check size={10} strokeWidth={3.5} /> : s.n}
              </span>
              <span
                className={`whitespace-nowrap text-xs sm:text-[13px] ${
                  active
                    ? "font-medium text-[var(--color-ink)] dark:text-white"
                    : "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]"
                }`}
              >
                <span className="sm:hidden">{s.short}</span>
                <span className="hidden sm:inline">{s.label}</span>
              </span>
              {/* The mark closes every step, at the client's request. Dimmed
                  on the steps that are not the live one so three of them in a
                  row read as a signature and not as three buttons. */}
              <LogoMark
                size={12}
                className={`shrink-0 transition-opacity ${active ? "opacity-100" : "opacity-40"}`}
              />
            </span>

            {i < STEPS.length - 1 && (
              <span aria-hidden className="h-px w-4 shrink-0 bg-black/15 dark:bg-white/20 sm:w-8" />
            )}
          </li>
        );
      })}
    </ol>
  );
}
