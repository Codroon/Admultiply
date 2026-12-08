"use client";

import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { viewportOnce } from "@/lib/motion";

/* The last thing said before the footer: the client's closing line at the
   size of the opening one, on the same dark panel the product is shown on
   further up, so the page ends the way its centrepiece looked. */
export function FinalCta() {
  return (
    <section className="px-4 pb-6 pt-10 sm:px-6 sm:pt-16">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={viewportOnce}
        transition={{ duration: 0.6 }}
        className="relative isolate mx-auto max-w-[1392px] overflow-hidden rounded-[20px] bg-zinc-950 px-6 py-16 text-center text-white ring-1 ring-white/10 sm:rounded-[28px] sm:px-12 sm:py-24 lg:py-32"
      >
        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute -bottom-72 left-1/2 h-[30rem] w-[46rem] -translate-x-1/2 rounded-[50%] bg-brand-500/45 blur-[120px] sm:w-[70rem]" />
          <div className="absolute -bottom-40 left-[20%] hidden h-72 w-96 rounded-[50%] bg-rose-400/20 blur-[110px] sm:block" />
        </div>

        <h2 className="hero-title mx-auto max-w-4xl text-balance">
          Extend the lifespan of your winning creatives.{" "}
          <span className="text-brand-400">Multiply what works.</span>
        </h2>

        <a
          href="/signup"
          className={buttonClass({ size: "lg", className: "group mt-9 w-full px-8 sm:mt-10 sm:w-auto" })}
        >
          Start for Free
          <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
        </a>
      </motion.div>
    </section>
  );
}
