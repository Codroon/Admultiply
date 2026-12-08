"use client";

import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Nav } from "./nav";

/* The first screen.

   It holds four things and nothing else: the headline, the paragraph under
   it, the two buttons and one line of small print. A badge, a strip of
   numbers and a picture of the product used to share this screen, and the
   headline was set at 56px to leave them room. Now the product has the whole
   of the next section to itself, and the headline is set at 80px in the
   lighter voice the dashboard greets people in.

   The words are the client's. They are broken into three short lines by hand
   because the first sentence is five words long: left to wrap on its own it
   either runs the width of the window or drops one word onto a line by
   itself. "best-performing" is kept whole, so it never splits at its hyphen.

   One orange button, for the thing the page is for. The second is an
   outline, the same pair the dashboard uses. */
export function Hero() {
  return (
    <section className="relative isolate flex min-h-[min(100svh,56rem)] flex-col overflow-hidden">
      <Nav />

      {/* Light behind the type: one warm field low in the frame, so the
          headline sits on clean paper and the colour arrives under it. */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute left-1/2 top-[46%] h-[30rem] w-[44rem] -translate-x-1/2 rounded-[50%] bg-brand-400/25 blur-[120px] dark:bg-brand-500/20 sm:h-[36rem] sm:w-[72rem] sm:blur-[150px]" />
        <div className="absolute left-[12%] top-[58%] hidden h-80 w-80 rounded-full bg-amber-300/30 blur-[130px] dark:bg-amber-500/10 sm:block" />
        <div className="absolute right-[10%] top-[52%] hidden h-72 w-72 rounded-full bg-rose-300/25 blur-[130px] dark:bg-rose-500/10 sm:block" />
        <div
          className="absolute inset-0 opacity-[0.045] [--grid:#0a0a0a] dark:opacity-[0.06] dark:[--grid:#ffffff]"
          style={{
            backgroundImage:
              "linear-gradient(var(--grid) 1px, transparent 1px), linear-gradient(90deg, var(--grid) 1px, transparent 1px)",
            backgroundSize: "64px 64px",
            maskImage: "radial-gradient(ellipse 70% 60% at 50% 100%, black, transparent)",
            WebkitMaskImage: "radial-gradient(ellipse 70% 60% at 50% 100%, black, transparent)",
          }}
        />
        {/* The seam into the section below */}
        <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-[var(--color-canvas)] dark:to-[var(--color-canvas-dark)]" />
      </div>

      <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-4 pb-20 pt-32 text-center sm:px-6 sm:pb-24">
        {/* Line by line, each rising out of its own mask */}
        <h1 className="hero-title">
          <span className="reveal-line">
            <span style={{ animationDelay: "0.05s" }}>Multiply your</span>
          </span>
          <span className="reveal-line">
            <span style={{ animationDelay: "0.15s" }}>
              <span className="whitespace-nowrap">best-performing</span> ads
            </span>
          </span>
          <span className="reveal-line">
            <span style={{ animationDelay: "0.25s" }} className="text-brand-500">
              Maximise your ROI.
            </span>
          </span>
        </h1>

        <motion.p
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.5 }}
          className="mt-7 max-w-[40rem] text-pretty text-[17px] leading-relaxed text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)] sm:mt-8 sm:text-xl sm:leading-relaxed"
        >
          Turn your best-performing ads into multiple, ready-to-test creative
          variations in seconds with AdMultiply. Beat ad fatigue, extend the
          lifespan of your winning ads and get more from every creative.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.62 }}
          className="mt-9 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row"
        >
          <a
            href="/signup"
            className={buttonClass({ size: "lg", className: "group w-full px-8 sm:w-auto" })}
          >
            Start for Free
            <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
          </a>
          <a
            href="#how-it-works"
            className={buttonClass({
              variant: "secondary",
              size: "lg",
              className: "w-full bg-white/60 px-8 backdrop-blur dark:bg-white/[0.04] sm:w-auto",
            })}
          >
            See How It Works
          </a>
        </motion.div>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.7, delay: 0.78 }}
          className="mt-6 text-[13px] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]"
        >
          1 winning ad video = 3 new creative variations. Cancel anytime.
        </motion.p>
      </div>
    </section>
  );
}
