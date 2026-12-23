"use client";

import { DashLink as Link } from "@/components/dashboard/dash-link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import {
  ArrowLeft,
  ChevronRight,
  CreditCard,
  History,
  ReceiptText,
  SunMoon,
  UserRound,
} from "lucide-react";
import { Card } from "@/components/ui/card";

const ROOT = "/dashboard/settings";

const ITEMS = [
  { href: `${ROOT}/subscription`, label: "Subscription", icon: CreditCard },
  { href: `${ROOT}/invoices`, label: "Invoices", icon: ReceiptText },
  { href: `${ROOT}/token-history`, label: "Token history", icon: History },
  { href: `${ROOT}/account`, label: "Account", icon: UserRound },
  { href: `${ROOT}/appearance`, label: "Appearance", icon: SunMoon },
];

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const edge = "border-black/[0.08] dark:border-white/[0.08]";
const ring = "outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-500";

/* Settings: a list on the left, the chosen section on the right.

   On a desktop the list is a panel of its own beside the sidebar, with a
   back arrow at the top, and the section fills the rest. `/dashboard/settings`
   itself shows Subscription, the first item.

   A phone has no room for the two side by side, so they are two screens: the
   list, at `/dashboard/settings`, and then the section it leads to, with a
   way back above it. The same pages serve both. Which of the two a phone sees
   is decided here in CSS, from the address alone, so nothing waits on
   JavaScript and nothing jumps. */
export function SettingsFrame({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const atList = pathname === ROOT;
  // On a desktop the list address is Subscription, so that is what is lit.
  const isActive = (href: string) =>
    pathname === href || (atList && href === ITEMS[0].href);

  return (
    <>
      {/* Desktop: the list, as a panel beside the sidebar */}
      <aside
        className={`fixed inset-y-0 left-[72px] z-30 hidden w-[264px] flex-col border-r bg-white px-3 pb-4 pt-5 dark:bg-[var(--color-surface-dark-muted)] lg:flex ${edge}`}
      >
        <div className="flex items-center gap-3 px-1">
          <Link
            href="/dashboard"
            aria-label="Back to Home"
            title="Back to Home"
            className={`flex h-9 w-9 items-center justify-center rounded-lg bg-black/[0.05] transition-colors hover:bg-black/[0.09] dark:bg-white/[0.07] dark:hover:bg-white/[0.12] ${ring}`}
          >
            <ArrowLeft size={17} />
          </Link>
          <p className="text-xl font-semibold tracking-[-0.015em]">Settings</p>
        </div>

        <nav aria-label="Settings" className="mt-6 flex flex-col gap-0.5">
          {ITEMS.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex h-10 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors ${ring} ${
                  active
                    ? "bg-black/[0.07] text-[var(--color-ink)] dark:bg-white/[0.1] dark:text-white"
                    : `${muted} hover:bg-black/[0.05] hover:text-[var(--color-ink)] dark:hover:bg-white/[0.06] dark:hover:text-white`
                }`}
              >
                <item.icon size={17} strokeWidth={active ? 2.1 : 1.9} />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className="lg:pl-[264px]">
        <div className="mx-auto w-full max-w-[860px] px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
          {/* Phone: the list is its own screen */}
          {atList && (
            <div className="lg:hidden">
              <h1 className="title">Settings</h1>
              <Card className="mt-5 overflow-hidden">
                <nav aria-label="Settings" className="flex flex-col">
                  {ITEMS.map((item, i) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex h-14 items-center gap-3 px-4 text-[15px] font-medium active:bg-black/[0.04] dark:active:bg-white/[0.06] ${
                        i > 0 ? `border-t ${edge}` : ""
                      }`}
                    >
                      <item.icon size={18} strokeWidth={1.9} className={muted} />
                      <span className="flex-1">{item.label}</span>
                      <ChevronRight size={17} className={muted} />
                    </Link>
                  ))}
                </nav>
              </Card>
            </div>
          )}

          {/* Phone: a section, with the way back to the list above it */}
          {!atList && (
            <Link
              href={ROOT}
              className={`-ml-1 mb-4 inline-flex h-9 items-center gap-1.5 rounded-lg px-1 text-sm font-medium lg:hidden ${muted}`}
            >
              <ArrowLeft size={16} />
              Settings
            </Link>
          )}

          <div className={atList ? "hidden lg:block" : undefined}>{children}</div>
        </div>
      </div>
    </>
  );
}

/* The line every section opens with. */
export function SectionHead({ title, note }: { title: string; note?: string }) {
  return (
    <header>
      <h1 className="title">{title}</h1>
      {note && <p className={`mt-1.5 text-sm ${muted}`}>{note}</p>}
    </header>
  );
}

/* What a list shows before it has anything, or when it could not load. */
export function Quiet({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-5 py-14 text-center">
      <span className={`flex h-11 w-11 items-center justify-center rounded-xl bg-black/[0.05] dark:bg-white/[0.07] ${muted}`}>
        {icon}
      </span>
      <p className={`mt-4 text-sm ${muted}`}>{children}</p>
    </div>
  );
}
