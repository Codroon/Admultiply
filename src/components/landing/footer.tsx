"use client";

import { motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { COMPANY, LEGAL_PAGES } from "@/lib/company";
import { viewportOnce } from "@/lib/motion";
import { LANDING } from "@/lib/site";

/* The close of the page.

   A white card holding everything there is to read, floating over warm light
   that rises from the floor, with the wordmark at viewport scale underneath
   it. The card is the dashboard's card, so the last thing on the page is
   made of the same material as the product behind the sign up button.

   The links are grouped and honest. Everything under Product is a real
   place: two sections of the landing page and the pricing page. Contact is a
   real mailto. Legal lists the three documents by their full names, which is
   what a payment provider's reviewer looks for when checking the site.

   The wordmark's fill goes through a `--wm` custom property because it is
   set in an inline style, which Tailwind variants cannot reach. */

const GROUPS = [
  {
    title: "Product",
    links: [
      { label: "How it works", href: `${LANDING}#how-it-works` },
      { label: "Pricing", href: "/pricing" },
      { label: "FAQ", href: `${LANDING}#faq` },
    ],
  },
  {
    title: "Company",
    /* .io, not .com. This pointed at admultiply.com for months, a domain
       that is not ours, so every message sent from here went to a stranger
       or nowhere. */
    links: [{ label: "Contact", href: `mailto:${COMPANY.hello}` }],
  },
  {
    title: "Legal",
    links: LEGAL_PAGES.map(({ label, href }) => ({ label, href })),
  },
];

export function Footer() {
  const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

  return (
    <footer className="relative isolate overflow-hidden px-4 pt-10 sm:px-6 sm:pt-16">
      {/* Light coming up from the floor, under the card and behind the name */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[34rem]">
        <div className="absolute bottom-[-14rem] left-1/2 h-[30rem] w-[44rem] -translate-x-1/2 rounded-[50%] bg-brand-400/40 blur-[120px] dark:bg-brand-500/30 sm:w-[80rem]" />
        <div className="absolute bottom-[-10rem] left-[15%] hidden h-72 w-[28rem] rounded-[50%] bg-rose-300/30 blur-[120px] dark:bg-rose-500/10 sm:block" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={viewportOnce}
        transition={{ duration: 0.5 }}
        className="mx-auto max-w-[1240px] rounded-[20px] bg-white px-6 pb-6 pt-9 ring-1 ring-black/[0.08] dark:bg-[var(--color-surface-dark-card)] dark:ring-white/[0.08] sm:rounded-[28px] sm:px-12 sm:pb-8 sm:pt-12"
      >
        <div className="flex flex-col gap-10 lg:flex-row lg:justify-between">
          <div className="max-w-sm">
            <div className="flex items-center gap-2">
              <LogoMark size={28} />
              <span className="text-lg font-bold tracking-tight">AdMultiply</span>
            </div>
            <p className={`label-caps mt-5 ${muted}`}>
              Your AI-Powered Creative Performance Partner
            </p>
            <p className={`mt-3 text-sm leading-relaxed ${muted}`}>
              Turn high-performing ads into fresh, ready-to-test micro
              variations in seconds. Spend less time creating from scratch and
              more time testing, optimising and scaling what works.
            </p>
            <a
              href="/signup"
              className="group mt-5 inline-flex items-center gap-1.5 text-sm font-semibold transition-colors hover:text-brand-600 dark:hover:text-brand-400"
            >
              Get started
              <ArrowUpRight
                size={15}
                className="transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
              />
            </a>
          </div>

          {/* The document names are long. On a phone Legal takes a row of its
              own so each name stays on one line. From there up each column is as
              wide as what it holds, and the links only sit beside the
              description once there is room for both. */}
          <div className="grid grid-cols-2 gap-x-6 gap-y-9 sm:grid-cols-[auto_auto_auto] sm:gap-16 lg:shrink-0">
            {GROUPS.map((group) => (
              <nav
                key={group.title}
                aria-label={group.title}
                className={`flex flex-col gap-3 ${group.title === "Legal" ? "col-span-2 sm:col-span-1" : ""}`}
              >
                <span className="text-sm font-medium">{group.title}</span>
                {group.links.map((link) => (
                  <a
                    key={link.label}
                    href={link.href}
                    className={`text-sm transition-colors hover:text-[var(--color-ink)] dark:hover:text-white ${muted}`}
                  >
                    {link.label}
                  </a>
                ))}
              </nav>
            ))}
          </div>
        </div>

        <div
          className={`mt-12 flex flex-col items-start justify-between gap-2 border-t border-black/[0.08] pt-6 text-[13px] dark:border-white/[0.08] sm:flex-row sm:flex-wrap sm:items-center ${muted}`}
        >
          <span>
            © {new Date().getFullYear()} AdMultiply. All rights reserved.{" "}
            <span className="whitespace-nowrap">
              Powered by{" "}
              <a
                href="https://codroon.com"
                target="_blank"
                rel="noopener"
                className="font-medium underline underline-offset-2 transition-colors hover:text-[var(--color-ink)] dark:hover:text-white"
              >
                Codroon
              </a>
            </span>
          </span>
          <span>Cuts sized for TikTok, Reels and Shorts.</span>
        </div>
      </motion.div>

      {/* The wordmark, clipped by the bottom of the page */}
      <div aria-hidden className="pointer-events-none mt-6 select-none overflow-hidden sm:mt-10">
        <svg
          viewBox="0 0 1200 250"
          className="w-full [--wm:rgba(10,10,10,0.07)] dark:[--wm:rgba(255,255,255,0.07)]"
          role="presentation"
        >
          <text
            x="600"
            y="202"
            textAnchor="middle"
            textLength="1176"
            lengthAdjust="spacing"
            style={{
              fontFamily: "var(--font-display)",
              fontWeight: 600,
              fontSize: 248,
              fill: "var(--wm)",
            }}
          >
            AdMultiply
          </text>
        </svg>
      </div>
    </footer>
  );
}
