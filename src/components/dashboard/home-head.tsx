"use client";

import { useSyncExternalStore } from "react";
import { FlowRail } from "./flow-rail";
import { useDashboard } from "./dashboard-provider";

/* The hour is the browser's, so the server cannot know it. It renders the
   line that is true at any hour, and the browser swaps in its own on arrival
   without an effect. */
const never = () => () => {};
const hourNow = () => new Date().getHours();
const noHour = () => -1;

function useGreeting() {
  const h = useSyncExternalStore(never, hourNow, noHour);
  if (h < 0) return "Welcome back";
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/* The top of Home: one calm line to the customer by name, what the product
   does in a sentence, and where they are in it. Nothing else sits above the
   upload box. */
export function HomeHead() {
  const { userName, jobs } = useDashboard();
  const greeting = useGreeting();
  const started = jobs.length > 0;

  return (
    <header className="flex flex-col items-center pt-2 text-center sm:pt-6">
      <h1 className="headline">
        {greeting}, <span className="text-brand-500">{userName}</span>
      </h1>
      <p className="mt-3 max-w-lg text-[15px] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
        {started
          ? "Your winning creatives are multiplying."
          : "Turn one winning ad into three repurposed micro ads"}
      </p>
      <div className="mt-6 max-w-full overflow-x-auto pb-1">
        <FlowRail />
      </div>
    </header>
  );
}
