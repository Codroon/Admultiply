"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Plus } from "lucide-react";

/* Questions as a flat list: a hairline, the question, a plus at the far
   end, the next hairline. Nothing is boxed. The landing page and the pricing
   page both use it, so the two read as one site.

   The first one starts open, so the list reads as something to use and not a
   row of closed doors. */
export function FaqList({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(0);

  return (
    <div className="border-t border-black/80 dark:border-white/70">
      {items.map((item, i) => {
        const isOpen = open === i;
        return (
          <div key={item.q} className="border-b border-black/80 dark:border-white/70">
            <h3>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : i)}
                className="group flex w-full items-center justify-between gap-6 py-6 text-left outline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-500 sm:py-9"
              >
                <span className="text-[17px] font-medium leading-snug tracking-[-0.01em] sm:text-xl">
                  {item.q}
                </span>
                <Plus
                  size={22}
                  strokeWidth={1.25}
                  className={`shrink-0 transition-transform duration-300 ease-out ${
                    isOpen ? "rotate-45" : "group-hover:rotate-90"
                  }`}
                />
              </button>
            </h3>

            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <p className="max-w-3xl pb-8 pr-10 text-[15px] leading-relaxed text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)] sm:pb-10 sm:text-[17px]">
                    {item.a}
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
    </div>
  );
}
