"use client";

import { DashLink as Link } from "@/components/dashboard/dash-link";
import { usePathname } from "next/navigation";
import { useCallback, useRef, useState, type MouseEvent, type ReactNode } from "react";
import {
  ChevronsUpDown,
  Coins,
  Home,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/logo";
import { ToastProvider } from "@/components/ui/toast";
import { getPlan } from "@/lib/plans";
import { CheckoutReturn } from "./checkout-return";
import { DashboardProvider, useDashboard, type Account } from "./dashboard-provider";
import { PlansOverlay } from "./plans-overlay";
import { Avatar, ProfileMenu } from "./profile-menu";
import { SIDEBAR_BOOT, useFromServer, useSidebar } from "./sidebar-state";
import { UpgradeModal } from "./upgrade-modal";

const NAV = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/dashboard/library", label: "Library", icon: Library },
];

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const edge = "border-black/[0.08] dark:border-white/[0.08]";
const panel = "bg-white dark:bg-[var(--color-surface-dark-muted)]";
const soft = "hover:bg-black/[0.05] dark:hover:bg-white/[0.06]";
const ring =
  "outline-offset-2 focus-visible:outline-2 focus-visible:outline-brand-500";

export function DashboardShell({
  children,
  account = null,
}: {
  children: ReactNode;
  account?: Account | null;
}) {
  return (
    // `workspace` carries the dashboard's quieter dark values and colours the
    // page behind it; both are in globals.css.
    <div className="workspace bg-[var(--color-canvas)] text-[var(--color-ink)] dark:bg-[var(--color-canvas-dark)] dark:text-[var(--color-ink-dark)]">
      <ToastProvider>
        <DashboardProvider account={account}>
          <ShellInner>{children}</ShellInner>
          <PlansOverlay />
          <UpgradeModal />
          <CheckoutReturn />
        </DashboardProvider>
      </ToastProvider>
    </div>
  );
}

/* The frame around every dashboard screen.

   A sidebar with the two places there are to go, Home and Library, and the
   account at the foot of it. It starts slim, icons only. Hovering the logo
   at the top turns it into a toggle, and that opens the sidebar to its full
   width, with the names written out. The choice is kept on the device.

   Everything about the account, the plan, the tokens, settings and
   logging out, is one menu behind the avatar so none of it takes a
   permanent place on screen. The page itself gets the rest of the window,
   with no bar across the top.

   Both shapes of the sidebar are in the page and CSS shows one of them, from
   `data-sidebar` on the root (see sidebar-state.ts). That is what lets a
   stored choice be right on the first paint, before React has started.

   On a phone the sidebar becomes a bar along the bottom edge with the same
   three things in it, and the menu opens as a sheet from that edge. */
function ShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { userName, tokens, plan, openPlans, plansOpen } = useDashboard();
  const [wide, setWide] = useSidebar();
  const fromServer = useFromServer();
  const [menuOpen, setMenuOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  /* Settings brings a list of its own and sits it beside the sidebar, so
     there the sidebar stays slim and the page is not boxed into a column. */
  const inSettings = pathname.startsWith("/dashboard/settings");

  const toggleMenu = (e: MouseEvent<HTMLElement>) => {
    opener.current = e.currentTarget;
    setMenuOpen((o) => !o);
  };

  /* The button that was pressed is gone the moment the other sidebar is
     shown, so focus is handed to the button that undoes it. */
  const setSidebar = (open: boolean) => {
    setMenuOpen(false);
    setWide(open);
    requestAnimationFrame(() =>
      (open ? closeButton : openButton).current?.focus({ preventScroll: true })
    );
  };

  const isActive = (href: string) =>
    href === "/dashboard" ? pathname === href : pathname.startsWith(href);

  const tokenWords = `${tokens} ${tokens === 1 ? "token" : "tokens"}`;
  const out = tokens <= 0;

  return (
    <div
      suppressHydrationWarning
      className="shell min-h-dvh"
      data-sidebar={wide ? "open" : "closed"}
      data-slim={inSettings ? "" : undefined}
      // While the plans cover the screen, nothing under them takes a click,
      // a tab stop or a screen reader's attention.
      inert={plansOpen}
    >
      {fromServer && <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT }} />}

      {/* Sidebar, slim */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden w-[72px] flex-col items-center border-r pb-4 pt-5 lg:flex wide:hidden ${panel} ${edge}`}
      >
        {inSettings ? (
          <Link href="/dashboard" aria-label="AdMultiply home" className={`rounded-lg ${ring}`}>
            <LogoMark size={44} />
          </Link>
        ) : (
          <button
            ref={openButton}
            type="button"
            aria-label="Open sidebar"
            aria-expanded={false}
            title="Open sidebar"
            onClick={() => setSidebar(true)}
            className={`group/logo relative flex h-11 w-11 items-center justify-center rounded-lg ${ring}`}
          >
            <LogoMark
              size={44}
              className="transition-opacity duration-150 group-hover/logo:opacity-0 group-focus-visible/logo:opacity-0"
            />
            <span
              aria-hidden
              className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/[0.06] opacity-0 transition-opacity duration-150 group-hover/logo:opacity-100 group-focus-visible/logo:opacity-100 dark:bg-white/[0.1]"
            >
              <PanelLeftOpen size={19} strokeWidth={1.9} />
            </span>
          </button>
        )}

        <nav aria-label="Main" className="mt-7 flex flex-col items-center gap-2">
          {NAV.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`group flex w-14 flex-col items-center gap-1 rounded-lg text-[10.5px] font-medium transition-colors ${
                  active ? "text-[var(--color-ink)] dark:text-white" : `${muted} hover:text-[var(--color-ink)] dark:hover:text-white`
                }`}
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                    active
                      ? "bg-black/[0.07] dark:bg-white/[0.1]"
                      : "group-hover:bg-black/[0.05] dark:group-hover:bg-white/[0.06]"
                  }`}
                >
                  <item.icon size={18} strokeWidth={active ? 2.2 : 1.9} />
                </span>
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col items-center gap-3">
          {/* The balance, always in view. It goes where more of them are. */}
          <button
            type="button"
            onClick={openPlans}
            aria-label={`${tokenWords} left. Get more`}
            title={`${tokenWords} left`}
            className={`flex w-12 flex-col items-center gap-0.5 rounded-lg py-1.5 text-xs font-semibold transition-colors ${soft} ${ring} ${
              out ? "text-red-600 dark:text-red-400" : ""
            }`}
          >
            <Coins size={17} className={out ? undefined : "text-brand-500"} />
            {tokens}
          </button>
          <button
            type="button"
            data-profile-trigger
            aria-label="Account"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            onClick={toggleMenu}
            className={`rounded-full transition-shadow ${ring} ${
              menuOpen
                ? "ring-2 ring-black/25 ring-offset-2 ring-offset-white dark:ring-white/40 dark:ring-offset-[var(--color-surface-dark-muted)]"
                : "hover:ring-2 hover:ring-black/10 hover:ring-offset-2 hover:ring-offset-white dark:hover:ring-white/20 dark:hover:ring-offset-[var(--color-surface-dark-muted)]"
            }`}
          >
            <Avatar name={userName} className="h-9 w-9 text-sm" />
          </button>
        </div>
      </aside>

      {/* Sidebar, open */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden w-[248px] flex-col border-r px-3 pb-3 pt-4 wide:flex wide:animate-[fade-in_0.16s_ease-out] ${panel} ${edge}`}
      >
        <div className="flex items-center justify-between gap-2 pl-1">
          <Link href="/dashboard" aria-label="AdMultiply home" className={`rounded-lg ${ring}`}>
            <Logo size={36} />
          </Link>
          <button
            ref={closeButton}
            type="button"
            aria-label="Close sidebar"
            aria-expanded
            title="Close sidebar"
            onClick={() => setSidebar(false)}
            className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${muted} hover:text-[var(--color-ink)] dark:hover:text-white ${soft} ${ring}`}
          >
            <PanelLeftClose size={19} strokeWidth={1.9} />
          </button>
        </div>

        <nav aria-label="Main" className="mt-6 flex flex-col gap-0.5">
          {NAV.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex h-10 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors ${ring} ${
                  active
                    ? "bg-black/[0.07] text-[var(--color-ink)] dark:bg-white/[0.1] dark:text-white"
                    : `${muted} ${soft} hover:text-[var(--color-ink)] dark:hover:text-white`
                }`}
              >
                <item.icon size={18} strokeWidth={active ? 2.2 : 1.9} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className={`mt-auto flex flex-col gap-1 border-t pt-2 ${edge}`}>
          <button
            type="button"
            onClick={openPlans}
            className={`flex h-10 items-center gap-3 rounded-lg px-2.5 text-left text-sm font-medium transition-colors ${soft} ${ring}`}
          >
            <Coins size={17} className={out ? "text-red-600 dark:text-red-400" : "text-brand-500"} />
            <span className={`min-w-0 flex-1 truncate ${out ? "text-red-600 dark:text-red-400" : ""}`}>
              {tokenWords} left
            </span>
            <span className={`text-xs font-normal ${muted}`}>Get more</span>
          </button>
          <button
            type="button"
            data-profile-trigger
            aria-label={`Account, ${userName}`}
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            onClick={toggleMenu}
            className={`flex items-center gap-2.5 rounded-lg p-2 text-left transition-colors ${ring} ${
              menuOpen ? "bg-black/[0.06] dark:bg-white/[0.08]" : soft
            }`}
          >
            <Avatar name={userName} className="h-9 w-9 text-sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{userName}</span>
              <span className={`block truncate text-xs ${muted}`}>{getPlan(plan).name} plan</span>
            </span>
            <ChevronsUpDown size={15} className={muted} />
          </button>
        </div>
      </aside>

      {/* Phone top bar */}
      <header
        className={`fixed inset-x-0 top-0 z-40 flex h-14 items-center justify-between border-b bg-[var(--color-canvas)]/90 px-4 backdrop-blur-xl dark:bg-[var(--color-canvas-dark)]/90 lg:hidden ${edge}`}
      >
        <Link href="/dashboard" aria-label="AdMultiply home">
          <LogoMark size={36} />
        </Link>
        <button
          type="button"
          onClick={openPlans}
          aria-label={`${tokenWords} left. Get more`}
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${edge} ${
            out ? "text-red-600 dark:text-red-400" : ""
          }`}
        >
          <Coins size={14} className={out ? undefined : "text-brand-500"} />
          {tokenWords}
        </button>
      </header>

      {/* The page */}
      <div className="flex min-h-dvh min-w-0 flex-col pb-[calc(4.25rem+env(safe-area-inset-bottom))] pt-14 lg:pb-0 lg:pl-[72px] lg:pt-0 wide:pl-[248px]">
        <main
          className={
            inSettings
              ? "flex-1"
              : "mx-auto w-full max-w-[1120px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10"
          }
        >
          {children}
        </main>
      </div>

      {/* Phone bottom bar */}
      <nav
        aria-label="Main"
        className={`fixed inset-x-0 bottom-0 z-40 flex items-stretch border-t bg-white/95 backdrop-blur-xl dark:bg-[var(--color-surface-dark-muted)]/95 lg:hidden ${edge}`}
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {NAV.map((item) => {
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-1 flex-col items-center gap-1 pb-2 pt-2.5 text-[10.5px] font-medium ${
                active ? "text-[var(--color-ink)] dark:text-white" : muted
              }`}
            >
              <item.icon size={20} strokeWidth={active ? 2.2 : 1.9} />
              {item.label}
            </Link>
          );
        })}
        <button
          type="button"
          data-profile-trigger
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={toggleMenu}
          className={`flex flex-1 flex-col items-center gap-1 pb-2 pt-2.5 text-[10.5px] font-medium ${
            menuOpen ? "text-[var(--color-ink)] dark:text-white" : muted
          }`}
        >
          <Avatar name={userName} className="h-5 w-5 text-[10px]" />
          Account
        </button>
      </nav>

      <ProfileMenu open={menuOpen} onClose={closeMenu} trigger={opener} />
    </div>
  );
}
