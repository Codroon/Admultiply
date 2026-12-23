"use client";

import { useEffect, useRef, useState } from "react";
import { loadStripe } from "@stripe/stripe-js/pure";
import type { StripeEmbeddedCheckout } from "@stripe/stripe-js";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { UNREACHABLE, goToStripe } from "@/lib/go-to-stripe";
import type { Plan } from "@/lib/plans";
import { useDashboard } from "./dashboard-provider";
import { PlanFacts, PlanPrice } from "./plan-facts";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

type Answer = { ok: boolean; error?: string; url?: string; clientSecret?: string };

/* How long to wait for a sign that the form is drawn before showing it
   anyway. The sign is ours to guess at, and a missed one must not hide it. */
const LONG_ENOUGH = 6000;

/* Paying, without leaving AdMultiply.

   Beside what was chosen is Stripe's form, inside a frame of Stripe's: the
   card number is typed into their page and never touches ours. Stripe sends
   the customer on to Subscription when the payment is through, and
   checkout-return.tsx takes it from there.

   The form sits on white in the dark theme too. Stripe draws the part with
   the card number on white whatever it is asked for, and half a dark form
   looks broken.

   Someone who already pays for a plan is changing it, not starting one. The
   server answers with Stripe's own page for that, and they go there. */
export function CheckoutView({ plan, publicKey }: { plan: Plan; publicKey: string | null }) {
  const { openPlans } = useDashboard();
  const place = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [problem, setProblem] = useState("");
  // Whether Stripe's own page is worth offering: only when ours is what failed.
  const [elsewhere, setElsewhere] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let left = false;
    let form: StripeEmbeddedCheckout | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let watch: ResizeObserver | undefined;

    const fail = (why: string, ours: boolean) => {
      if (left) return;
      left = true;
      setProblem(why);
      setElsewhere(ours);
      setState("failed");
    };

    /* What the server says, or nothing when it has been dealt with here. */
    const ask = async (): Promise<string | null> => {
      let answer: Answer | null = null;
      try {
        const res = await fetch("/api/billing/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ plan: plan.id, inside: publicKey !== null }),
        });
        answer = await res.json().catch(() => null);
      } catch {
        fail(UNREACHABLE, false);
        return null;
      }
      if (left) return null;
      if (answer?.url) {
        left = true;
        window.location.assign(answer.url);
        return null;
      }
      if (!answer?.clientSecret) {
        fail(answer?.error ?? "We could not start checkout. Please try again.", false);
        return null;
      }
      return answer.clientSecret;
    };

    (async () => {
      // Both at once: neither needs the other, and each is a wait.
      const secret = ask();
      const stripe = publicKey ? await loadStripe(publicKey).catch(() => null) : null;
      if (left) return;
      // Something on their side of the screen keeps Stripe's script out.
      if (!stripe) {
        if (await secret) fail("The payment form did not load.", true);
        return;
      }
      try {
        const made = await stripe.createEmbeddedCheckoutPage({
          fetchClientSecret: async () => {
            const answer = await secret;
            if (!answer) throw new Error("no form to show");
            return answer;
          },
        });
        // Left while it was being made. Stripe allows one form at a time, so
        // it has to go or the next one is refused.
        const box = place.current;
        if (left || !box) return made.destroy();
        form = made;
        made.mount(box);

        /* Stripe's frame arrives empty at a set height, and takes the height
           of the form once there is one. */
        let empty = 0;
        const show = () => setState((s) => (s === "loading" ? "ready" : s));
        watch = new ResizeObserver(() => {
          const now = box.offsetHeight;
          if (empty && now !== empty) show();
          empty ||= now;
        });
        watch.observe(box);
        timer = setTimeout(show, LONG_ENOUGH);
      } catch {
        fail("The payment form did not load.", true);
      }
    })();

    return () => {
      left = true;
      clearTimeout(timer);
      watch?.disconnect();
      form?.destroy();
    };
  }, [plan.id, publicKey]);

  const leave = async () => {
    setLeaving(true);
    const why = await goToStripe("/api/billing/checkout", { plan: plan.id });
    if (why) setProblem(why);
    setLeaving(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-5">
      <button
        type="button"
        onClick={openPlans}
        className={`inline-flex items-center gap-1.5 self-start text-[13px] font-medium underline-offset-4 transition-colors hover:text-[var(--color-ink)] hover:underline dark:hover:text-white ${muted}`}
      >
        <ArrowLeft size={14} />
        All plans
      </button>

      <h1 className="title">{plan.cta}</h1>

      {/* The form first on a phone: it names the plan and the price itself. */}
      <div className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card className="order-2 p-5 sm:p-6 lg:sticky lg:top-10 lg:order-1">
          <h2 className="mb-4 text-[17px] font-semibold tracking-[-0.01em]">{plan.name}</h2>
          <PlanPrice plan={plan} />
          <PlanFacts plan={plan} className="mt-6" />
          <p className={`mt-5 text-xs leading-relaxed ${muted}`}>
            Payments are handled by Stripe. Cancel any time from Manage billing.
          </p>
        </Card>

        {state === "failed" ? (
          <Card className="order-1 flex flex-col items-center px-5 py-14 text-center lg:order-2">
            <p role="alert" className="max-w-sm text-sm font-medium">
              {problem}
            </p>
            {elsewhere ? (
              <Button className="mt-5" loading={leaving} onClick={leave}>
                Pay on Stripe&apos;s page
              </Button>
            ) : (
              <Button variant="secondary" className="mt-5" onClick={openPlans}>
                All plans
              </Button>
            )}
          </Card>
        ) : (
          <div className="relative order-1 min-h-[560px] overflow-hidden rounded-xl bg-white py-5 ring-1 ring-black/[0.08] sm:p-6 lg:order-2">
            {/* Over the form and not instead of it: a frame that is not on
                the page yet is a frame that has not started loading. */}
            {state === "loading" && (
              <div aria-busy="true" className="absolute inset-0 z-10 bg-white px-5 py-8 sm:px-6">
                <span className="sr-only">Loading the payment form</span>
                <div className="mx-auto max-w-[380px]">
                  {["h-4 w-44", "mt-3 h-8 w-56", "mt-8 h-12 w-full", "mt-6 h-40 w-full", "mt-6 h-12 w-full"].map(
                    (size) => (
                      <div key={size} className={`animate-pulse rounded-lg bg-black/[0.06] ${size}`} />
                    )
                  )}
                </div>
              </div>
            )}
            <div ref={place} data-payment-form={state} />
          </div>
        )}
      </div>
    </div>
  );
}
