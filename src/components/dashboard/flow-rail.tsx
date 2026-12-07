"use client";

import { Check } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { useDashboard } from "./dashboard-provider";

/* Where you are, right now.

   The old pills tracked lifetime onboarding: have you ever uploaded, have you
   ever previewed, have you ever downloaded. That answers a question nobody
   asks. What the customer wants to know standing on this page is which part
   of *this* job they are in and what happens next.

   Three steps, derived from the job itself so it cannot drift from what the
   page is actually showing. Drawn as one quiet line under the headline: a
   number, the words, and a hairline to the next. Only the step you are on
   carries colour. */

const STEPS = [
  { n: 1, label: "Upload your ad", short: "Upload" },
  { n: 2, label: "We cut three versions", short: "We cut" },
  { n: 3, label: "Review and download", short: "Download" },
] as const;

export function FlowRail() {
  const { jobs } = useDashboard();

  const working = jobs.some((j) => j.stage !== "ready" && j.stage !== "failed");
  const done = jobs.some((j) => j.stage === "ready");
  const current = working ? 2 : done ? 3 : 1;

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
