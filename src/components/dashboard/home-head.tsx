"use client";

import { useSyncExternalStore } from "react";
import { FlowRail } from "./flow-rail";
import { HomeHeadView } from "./home-head-view";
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
    <HomeHeadView greeting={greeting} userName={userName} started={started}>
      <FlowRail />
    </HomeHeadView>
  );
}
