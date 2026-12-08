"use client";

import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { viewportOnce } from "@/lib/motion";

/* The pitch, said once in full, between the product and the prices.

   This was a solid orange block with everything centred in it. Orange is the
   colour of the one button a screen is for, and a whole section of it left
   that button, in white, the quietest thing on its own panel. It is a white
   card on the page now, the same card the dashboard is made of: the claim
   large on the left, the reasoning and the button on the right, and the two
   closing lines along the bottom edge.

   The words are the client's, unchanged. */
export function ScaleCta() {
  const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
  const line = "border-black/[0.08] dark:border-white/[0.08]";

  return (
    <section className="px-4 py-10 sm:px-6 sm:py-16">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={viewportOnce}
        transition={{ duration: 0.6 }}
        className="mx-auto max-w-[1240px] overflow-hidden rounded-[20px] bg-white ring-1 ring-black/[0.08] dark:bg-[var(--color-surface-dark-card)] dark:ring-white/[0.08] sm:rounded-[28px]"
      >
        <div className="grid gap-8 px-6 py-10 sm:px-12 sm:py-16 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-end lg:gap-14 lg:px-16 lg:py-20">
          {/* A step under the opening headline, so each sentence keeps to
              one line beside the paragraph. */}
          <h2 className="hero-title hero-title-sm">
            Beat ad fatigue.
            <br />
            Scale what works
          </h2>

          <div>
            <p className={`text-base leading-relaxed sm:text-lg sm:leading-relaxed ${muted}`}>
              Maximise ROI from your best-performing ads with AdMultiply AI.
              Transform winning ads into high-converting micro variations in
              seconds. Helping brands, agencies and creators beat creative
              fatigue and scale profitable campaigns faster.
            </p>
            <a
              href="/signup"
              className={buttonClass({ size: "lg", className: "group mt-7 w-full px-8 sm:w-auto" })}
            >
              Get started for Free
              <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
            </a>
            <p className={`mt-4 text-[13px] ${muted}`}>
              3 free tokens every month. 1 token = 1 video processed (up to 90
              seconds).
            </p>
          </div>
        </div>

        <div
          className={`flex flex-col gap-2 border-t px-6 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-12 lg:px-16 ${line}`}
        >
          <p className={`label-caps ${muted}`}>Trusted by Creators and Marketing teams</p>
          <p className="text-sm">
            Try AdMultiply free. Generate up to 9 fresh creative variations
            every month
          </p>
        </div>
      </motion.div>
    </section>
  );
}
