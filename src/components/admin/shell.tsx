"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  BarChart3,
  CreditCard,
  ExternalLink,
  Film,
  Gauge,
  ListChecks,
  LogOut,
  Menu,
  MessageSquare,
  RefreshCw,
  Search,
  Users,
  X,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { ToastProvider } from "@/components/ui/toast";
import { Dropdown, DropdownItem } from "@/components/ui/dropdown";
import type { AdminSnapshot } from "@/lib/admin-types";
import { fmtAgo } from "@/lib/admin-stats";
import { AdminProvider, useAdmin } from "./admin-provider";
import { CommandPalette } from "./command-palette";
import { StatusDot } from "./primitives";

/* Sections, by their path on the admin's own address. On the main address
   the same pages sit under /admin, and href() adds that. */
const NAV = [
  { path: "/", label: "Overview", icon: Gauge },
  { path: "/users", label: "Users", icon: Users },
  { path: "/jobs", label: "Jobs", icon: Film },
  { path: "/ai-usage", label: "AI Usage & Cost", icon: BarChart3 },
  { path: "/billing", label: "Billing", icon: CreditCard },
  { path: "/waitlist", label: "Waitlist", icon: ListChecks },
  { path: "/feedback", label: "Feedback", icon: MessageSquare },
];

/* The section a pathname is in, whichever address it came from. Reading it
   this way also means the server and the browser agree on it, whether the
   path they see is /users or /admin/users. */
function sectionOf(pathname: string): string {
  const rest = pathname.replace(/^\/admin(?=\/|$)/, "") || "/";
  return NAV.find((n) => n.path !== "/" && rest.startsWith(n.path))?.path ?? "/";
}

/* How often the figures are read again while the tab is open. */
const REFRESH_MS = 60_000;

export function AdminShell({
  snapshot,
  base,
  customerSite,
  children,
}: {
  snapshot: AdminSnapshot;
  base: string;
  customerSite: string;
  children: ReactNode;
}) {
  return (
    <ToastProvider>
      <AdminProvider snapshot={snapshot} base={base} customerSite={customerSite}>
        <ShellInner>{children}</ShellInner>
        <CommandPalette />
      </AdminProvider>
    </ToastProvider>
  );
}

/* Reads the page again from the server: on moving to another section, every
   minute while the tab is in view, on coming back to the tab, and on asking.
   The data lives in the layout, and a layout is not read again on its own
   when moving between the pages under it. */
function useFreshness(now: number) {
  const router = useRouter();
  const pathname = usePathname();
  const [refreshing, start] = useTransition();
  const [clock, setClock] = useState(now);
  const first = useRef(true);
  const readAt = useRef(now);
  useEffect(() => {
    readAt.current = now;
  }, [now]);

  const refresh = () => start(() => router.refresh());

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    start(() => router.refresh());
  }, [pathname, router]);

  useEffect(() => {
    const tick = setInterval(() => {
      setClock(Date.now());
      if (document.visibilityState === "visible" && Date.now() - readAt.current >= REFRESH_MS) {
        start(() => router.refresh());
      }
    }, 10_000);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - readAt.current >= REFRESH_MS) {
        start(() => router.refresh());
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  return { refreshing, refresh, readAgo: fmtAgo(now, Math.max(clock, now)) };
}

function ShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { admin, services, billing, problems, now, href, customerSite, setPaletteOpen } = useAdmin();
  const [mobileNav, setMobileNav] = useState(false);
  const closeNav = () => setMobileNav(false);
  const { refreshing, refresh, readAgo } = useFreshness(now);

  const section = sectionOf(pathname);
  const title = NAV.find((n) => n.path === section)?.label ?? "Admin";

  const notWorking = services.filter((s) => s.status === "down" || s.status === "degraded").length;
  const stripeBase =
    billing.mode === "test" ? "https://dashboard.stripe.com/test" : "https://dashboard.stripe.com";
  const supabaseRef = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").match(/^https:\/\/([^.]+)\./)?.[1];

  /* The services behind the product, for what this panel does not show. */
  const external = [
    { label: "Stripe", href: `${stripeBase}/dashboard` },
    {
      label: "Supabase",
      href: supabaseRef ? `https://supabase.com/dashboard/project/${supabaseRef}` : "https://supabase.com/dashboard",
    },
    { label: "Railway", href: "https://railway.com/dashboard" },
    { label: "Cloudflare R2", href: "https://dash.cloudflare.com" },
    { label: "Resend", href: "https://resend.com/emails" },
    { label: "Vercel", href: "https://vercel.com/dashboard" },
  ];

  const navList = (
    <nav className="flex flex-col gap-0.5">
      {NAV.map((item) => {
        const active = item.path === section;
        return (
          <Link
            key={item.path}
            href={href(item.path)}
            onClick={closeNav}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors ${
              active
                ? "bg-brand-500/10 text-brand-600 dark:text-brand-400"
                : "text-[var(--color-ink-muted)] hover:bg-black/[0.04] hover:text-[var(--color-ink)] dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/5 dark:hover:text-white"
            }`}
          >
            <item.icon size={16} strokeWidth={2} />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );

  const externalList = (
    <div className="mt-6">
      <p className="px-2.5 pb-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
        Services
      </p>
      {external.map((x) => (
        <a
          key={x.label}
          href={x.href}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-black/[0.04] hover:text-[var(--color-ink)] dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/5 dark:hover:text-white"
        >
          {x.label}
          <ExternalLink size={11} className="opacity-50" />
        </a>
      ))}
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-[var(--color-surface-muted)] dark:bg-[var(--color-surface-dark)]">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-56 flex-col overflow-y-auto border-r border-[var(--color-border-subtle)] bg-white px-3 py-4 dark:border-[var(--color-border-dark-subtle)] dark:bg-[var(--color-surface-dark-muted)] lg:flex">
        <Link href={href("/")} className="flex items-center gap-2 px-2">
          <LogoMark size={26} />
          <span className="text-sm font-bold tracking-tight">AdMultiply</span>
          <span className="rounded bg-brand-500/12 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-brand-600 dark:text-brand-400">
            Admin
          </span>
        </Link>

        <div className="mt-5">{navList}</div>
        {externalList}

        <div className="mt-auto flex flex-col gap-2 pt-4">
          <Link
            href={href("/#health")}
            className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-black/[0.04] dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/5"
          >
            <StatusDot status={notWorking ? "degraded" : "operational"} pulse />
            {notWorking
              ? `${notWorking} service${notWorking === 1 ? "" : "s"} need${notWorking === 1 ? "s" : ""} a look`
              : "Everything is working"}
          </Link>
          <div className="flex items-center justify-between px-2.5">
            <span className="text-[11px] font-medium text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
              View mode
            </span>
            <ThemeToggle />
          </div>
          <AccountMenu name={admin.name} email={admin.email} customerHref={`${customerSite}/dashboard`} />
        </div>
      </aside>

      {/* Mobile nav drawer */}
      <AnimatePresence>
        {mobileNav && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileNav(false)}
              className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-sm lg:hidden"
            />
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-y-0 left-0 z-[71] flex w-64 flex-col overflow-y-auto bg-white px-3 py-4 shadow-2xl dark:bg-[var(--color-surface-dark-muted)] lg:hidden"
            >
              <div className="flex items-center justify-between px-2">
                <Logo />
                <button
                  onClick={() => setMobileNav(false)}
                  aria-label="Close menu"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-ink-muted)] hover:bg-black/5 dark:hover:bg-white/10"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="mt-5">{navList}</div>
              {externalList}
              <div className="mt-auto flex flex-col gap-2 pt-4">
                <div className="flex items-center justify-between px-2.5">
                  <span className="text-[11px] font-medium text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
                    View mode
                  </span>
                  <ThemeToggle />
                </div>
                <AccountMenu name={admin.name} email={admin.email} customerHref={`${customerSite}/dashboard`} />
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main column */}
      <div className="flex min-w-0 flex-1 flex-col lg:ml-56">
        <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface-muted)]/85 px-4 py-2.5 backdrop-blur-xl dark:border-[var(--color-border-dark-subtle)] dark:bg-[var(--color-surface-dark)]/85 sm:px-6">
          <button
            onClick={() => setMobileNav(true)}
            aria-label="Open menu"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-black/5 dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/10 lg:hidden"
          >
            <Menu size={17} />
          </button>

          <span className="truncate text-[13px] font-bold tracking-tight">{title}</span>

          <div className="ml-auto flex items-center gap-2">
            {billing.mode === "test" && (
              <span
                title="Stripe is using its test key. Upgrades go through with the test card and nobody is charged."
                className="hidden rounded-full bg-amber-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wide text-amber-600 ring-1 ring-amber-500/20 dark:text-amber-400 sm:inline"
              >
                Stripe test mode
              </span>
            )}
            <button
              onClick={refresh}
              disabled={refreshing}
              title="Read everything again"
              className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-black/5 hover:text-[var(--color-ink)] disabled:opacity-70 dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/10 dark:hover:text-white"
            >
              <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
              <span className="hidden tabular-nums sm:inline">
                {refreshing ? "Reading" : `Read ${readAgo}`}
              </span>
            </button>
            <button
              onClick={() => setPaletteOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-[var(--color-border-subtle)] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[var(--color-ink-muted)] transition-colors hover:border-brand-500/50 hover:text-[var(--color-ink)] dark:border-[var(--color-border-dark-subtle)] dark:bg-[var(--color-surface-dark-card)] dark:text-[var(--color-ink-dark-muted)] dark:hover:text-white"
            >
              <Search size={13} />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden rounded border border-black/10 bg-black/[0.04] px-1 py-px text-[10px] font-semibold dark:border-white/15 dark:bg-white/10 sm:inline">
                Ctrl K
              </kbd>
            </button>
            <div className="lg:hidden">
              <ThemeToggle />
            </div>
          </div>
        </header>

        {problems.length > 0 && (
          <div className="border-b border-amber-500/25 bg-amber-500/[0.07] px-4 py-2.5 sm:px-6">
            <div className="mx-auto flex max-w-[1400px] gap-2.5 text-[12px] text-amber-800 dark:text-amber-300">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <div className="min-w-0">
                <p className="font-semibold">Part of this page could not be read, so some figures are missing.</p>
                <ul className="mt-0.5 space-y-0.5 break-words opacity-90">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 sm:px-6 sm:py-6">
          {children}
        </main>
      </div>
    </div>
  );
}

function AccountMenu({ name, email, customerHref }: { name: string; email: string; customerHref: string }) {
  return (
    <Dropdown
      side="top"
      align="start"
      trigger={
        <div className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-black/[0.04] dark:hover:bg-white/5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-400 to-brand-600 text-xs font-bold uppercase text-white">
            {name.charAt(0)}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-semibold">{name}</span>
            <span className="block truncate text-[10px] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
              Administrator
            </span>
          </span>
        </div>
      }
    >
      <div className="border-b border-[var(--color-border-subtle)] px-3 py-2 dark:border-[var(--color-border-dark-subtle)]">
        <p className="truncate text-xs font-semibold">{email}</p>
      </div>
      <div className="pt-1">
        {/* A plain link: on the admin's own address the customer site is
            another address, which Link is not for. */}
        <a href={customerHref}>
          <DropdownItem icon={<ExternalLink size={14} />}>Customer view</DropdownItem>
        </a>
        {/* A form, not an onClick, because signing out is a POST. A GET would
            let any other site sign someone out with an image tag, and a real
            form still works if the JavaScript has not loaded.

            stopPropagation is load bearing. The menu panel closes itself on
            any click inside it, and a submit button that leaves the DOM before
            the browser gets to it submits nothing. Letting the menu stay open
            costs nothing here, the page navigates away a moment later. */}
        <form action="/auth/signout" method="post">
          <DropdownItem
            type="submit"
            onClick={(event) => event.stopPropagation()}
            icon={<LogOut size={14} />}
            danger
          >
            Log out
          </DropdownItem>
        </form>
      </div>
    </Dropdown>
  );
}
