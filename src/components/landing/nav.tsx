"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonClass } from "@/components/ui/button";
import { LANDING } from "@/lib/site";

/* Pricing has its own page. The other two are sections of the landing page,
   addressed in full so they still work from the pricing page. */
const links = [
  { href: `${LANDING}#how-it-works`, label: "How It Works" },
  { href: "/pricing", label: "Pricing" },
  { href: `${LANDING}#faq`, label: "FAQ" },
];

/* A floating island, not a bar across the top.

   This was a full width bar: transparent over the hero, fading to a blurred
   strip once you scrolled. The island is the shape the client asked for, and
   the reason it works better here is that it stops competing with the hero.
   A bar runs edge to edge and draws a line under itself, which cuts the page
   in two at exactly the point the headline is trying to own. A pill sits on
   top of the page instead of slicing it, so the hero reads as one thing with
   the navigation floating over it.

   It is visible at every scroll position rather than fading in, because an
   island that appears from nothing is a jump rather than a transition. What
   changes on scroll is the shadow: shallow at the top where there is nothing
   underneath it, deeper once content is passing beneath.

   Its corners and its button are the dashboard's: a 16px corner around an
   8px button set 8px in, so the two curves run parallel. It was a full pill
   with a pill inside, which belonged to a different product from the one a
   visitor lands in after signing up. */
export function Nav() {
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <motion.header
      initial={{ y: -24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
      className="fixed inset-x-0 top-0 z-50 px-3 pt-3 sm:px-5 sm:pt-4"
    >
      {/* pr is tighter than pl on purpose: the right end finishes on a filled
          button, which carries its own visual padding, so matching the left
          would leave the button marooned in the middle of a gap. */}
      <div
        className={`mx-auto flex h-14 max-w-[1120px] items-center justify-between rounded-2xl border border-black/[0.08] bg-white/85 pl-4 pr-2 backdrop-blur-xl transition-shadow duration-300 dark:border-white/[0.08] dark:bg-[var(--color-surface-dark-muted)]/85 sm:pl-5 ${
          scrolled
            ? "shadow-[0_10px_30px_-12px_rgba(21,18,16,0.3)] dark:shadow-[0_10px_30px_-12px_rgba(0,0,0,0.9)]"
            : "shadow-[0_6px_20px_-14px_rgba(21,18,16,0.22)] dark:shadow-[0_6px_20px_-14px_rgba(0,0,0,0.7)]"
        }`}
      >
        {/* The logo is the way home from every page this bar is on. On the
            homepage itself a link to where you already are does nothing, so
            there it takes you back to the top. */}
        <Link
          href={LANDING}
          aria-label="AdMultiply home"
          className="rounded-lg"
          onClick={() => {
            if (window.location.pathname === LANDING) window.scrollTo({ top: 0 });
          }}
        >
          <Logo size={28} />
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              className="rounded-lg px-3.5 py-1.5 text-sm font-medium text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-ink)] dark:text-[var(--color-ink-dark-muted)] dark:hover:text-white"
            >
              {link.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-1 sm:gap-1.5">
          {/* Hidden on a phone. Measured at 393px the logo and this toggle
              met at exactly the same pixel with no gap between them, and a
              wordmark touching a control reads as broken even when nothing
              technically overlaps. Of the things in this row the toggle is
              the one a first time visitor needs least. The cost is real
              though: the site opens in light for everyone (the theme
              provider is set to light with system following off), so on a
              phone there is no way to switch this page to dark. Signed in
              users still can, from Settings. Log in stays, for the reason
              below. */}
          <span className="hidden sm:flex">
            <ThemeToggle />
          </span>
          {/* Two actions now that accounts exist. Returning customers are the
              quieter of the two: they already know where they are going, and
              the loud button belongs to the people who do not. It stays on a
              phone as well, tighter, because sending someone who already pays
              us through a signup screen to find the way back in is rude. */}
          <a
            href="/login"
            className="inline-flex items-center whitespace-nowrap rounded-lg px-2 py-2 text-sm font-medium text-[var(--color-ink-muted)] transition-colors hover:text-[var(--color-ink)] dark:text-[var(--color-ink-dark-muted)] dark:hover:text-white sm:px-3"
          >
            Log in
          </a>
          {/* The dark button, not the orange one. This bar is on screen the
              whole way down the page, and orange is kept for the one thing
              each screen is asking for. */}
          <a
            href="/signup"
            className={buttonClass({ variant: "dark", size: "md", className: "sm:px-5" })}
          >
            Get started
          </a>
        </div>
      </div>
    </motion.header>
  );
}
