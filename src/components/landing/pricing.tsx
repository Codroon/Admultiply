"use client";

import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { fadeUp, staggerFast, viewportOnce } from "@/lib/motion";
import { PLANS } from "@/lib/plans";
import { PlanCard } from "./plan-card";

/* The six plans, three across in two rows.

   There were five narrow columns here, with Free and Free Plus+ sharing one
   card behind a switch, so one of the six prices was always hidden. Six wide
   cards show every plan at once and leave each one room to be read.

   On the landing page it ends with a way through to the full comparison. On
   the pricing page the comparison is the next thing down, so the link is
   left off there. */
export function Pricing({ page = false }: { page?: boolean }) {
  const Heading = page ? "h1" : "h2";

  return (
    <section id="pricing" className="scroll-mt-24 px-4 py-20 sm:px-6 lg:py-28">
      <div className="mx-auto max-w-[1240px]">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={viewportOnce}
          transition={{ duration: 0.5 }}
          className="text-center"
        >
          <Heading className={page ? "hero-title text-balance" : "headline text-balance"}>
            Choose the right plan for you
          </Heading>
          <p className="mx-auto mt-5 max-w-2xl text-base text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)] sm:text-lg">
            Whether you&apos;re a creator, brand or agency, there&apos;s an
            AdMultiply plan to help you beat creative fatigue and maximise ROI.
          </p>
        </motion.div>

        <motion.div
          variants={staggerFast}
          initial="hidden"
          whileInView="visible"
          viewport={viewportOnce}
          className="mt-12 grid gap-4 sm:mt-14 sm:grid-cols-2 lg:grid-cols-3"
        >
          {PLANS.map((plan) => (
            <motion.div key={plan.id} variants={fadeUp} className="flex">
              <div className="flex w-full flex-col [&>*]:flex-1">
                <PlanCard plan={plan} />
              </div>
            </motion.div>
          ))}
        </motion.div>

        {!page && (
          <p className="mt-10 text-center">
            <a
              href="/pricing#compare"
              className="group inline-flex items-center gap-1.5 text-sm font-medium underline decoration-black/25 underline-offset-4 transition-colors hover:decoration-black dark:decoration-white/30 dark:hover:decoration-white"
            >
              Compare plans
              <ArrowRight size={14} className="transition-transform group-hover:translate-x-0.5" />
            </a>
          </p>
        )}
      </div>
    </section>
  );
}
