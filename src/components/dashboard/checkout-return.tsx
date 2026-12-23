"use client";

import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/toast";
import { wait } from "@/lib/go-to-stripe";
import { getPlan } from "@/lib/plans";
import { useDashboard } from "./dashboard-provider";

/* What the address bar asks for when a dashboard page opens.

   `?checkout=`: coming back from Stripe. Stripe returns the customer the
   moment they pay, and tells our server about the payment separately,
   usually a second or two later. So arriving back is not proof of anything
   and changes nothing by itself: this only asks the server, a few times,
   whether they are on the plan they paid for yet, and says so when they are.
   Often they already are, when Stripe told us before it sent them back.

   `?plans=1`: open the plans. It is how a link from outside the dashboard,
   the pricing page's "Get Starter" for one, lands on them.

   Read from the address bar rather than through useSearchParams, which would
   put every page behind a Suspense boundary for one toast. It sits in the
   shell, so it works on whichever page Stripe sends them back to. */
export function CheckoutReturn() {
  const { plan, refreshAccount, openPlans } = useDashboard();
  const toast = useToast();
  const planAtArrival = useRef(plan);

  useEffect(() => {
    const asked = new URLSearchParams(window.location.search);
    const outcome = asked.get("checkout");
    const plans = asked.get("plans");
    const paidFor = asked.get("plan");
    if (!outcome && !plans) return;
    // Clear it, so a refresh does not announce the same payment again.
    window.history.replaceState(null, "", window.location.pathname);

    if (plans) openPlans();
    if (!outcome) return;

    if (outcome === "cancelled") {
      toast("Checkout cancelled. Nothing was charged.", "info");
      return;
    }

    let left = false;
    (async () => {
      const before = planAtArrival.current;
      for (let i = 0; i < 12 && !left; i++) {
        const now = i === 0 && before === paidFor ? before : await refreshAccount();
        if (now && (paidFor ? now === paidFor : now !== before)) {
          toast(`You are now on ${getPlan(now).name}`);
          return;
        }
        await wait(1500);
      }
      if (!left) toast("Payment received. Your plan will update in a moment.", "info");
    })();
    return () => {
      left = true;
    };
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
