"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Coins, Home, Library } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { ToastProvider } from "@/components/ui/toast";
import { DashboardProvider, useDashboard, type Account } from "./dashboard-provider";
import { Avatar, ProfileMenu } from "./profile-menu";
import { UpgradeModal } from "./upgrade-modal";
import { WorkspaceSurface, WorkspaceThemeProvider } from "./workspace-theme";

const NAV = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/dashboard/library", label: "Library", icon: Library },
];

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const edge = "border-black/[0.08] dark:border-white/[0.08]";

export function DashboardShell({
  children,
  account = null,
}: {
  children: ReactNode;
  account?: Account | null;
}) {
  return (
    <WorkspaceThemeProvider>
      <WorkspaceSurface>
        <ToastProvider>
          <DashboardProvider account={account}>
            <ShellInner>{children}</ShellInner>
            <UpgradeModal />
          </DashboardProvider>
        </ToastProvider>
      </WorkspaceSurface>
    </WorkspaceThemeProvider>
  );
}

/* The frame around every dashboard screen.

   A slim rail with the two places there are to go, Home and Library, and the
   account at the foot of it. Everything about the account, the plan, the
   tokens, settings, the theme and logging out, is one menu behind the avatar
   so none of it takes a permanent place on screen. The page itself gets the
   rest of the window, with no bar across the top.

   On a phone the rail becomes a bar along the bottom edge with the same
   three things in it, and the menu opens as a sheet from that edge. */
function ShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { userName, tokens } = useDashboard();
  const [menuOpen, setMenuOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  const toggleMenu = (e: MouseEvent<HTMLElement>) => {
    opener.current = e.currentTarget;
    setMenuOpen((o) => !o);
  };

  const isActive = (href: string) =>
    href === "/dashboard" ? pathname === href : pathname.startsWith(href);

  const tokenWords = `${tokens} ${tokens === 1 ? "token" : "tokens"}`;

  return (
    <div className="min-h-dvh">
      {/* Desktop rail */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden w-[72px] flex-col items-center border-r bg-white pb-4 pt-5 dark:bg-[var(--color-surface-dark-muted)] lg:flex ${edge}`}
      >
        <Link href="/dashboard" aria-label="AdMultiply home" className="rounded-lg">
          <LogoMark size={44} />
        </Link>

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
          <Link
            href="/dashboard/billing#plans"
            aria-label={`${tokenWords} left. Get more`}
            title={`${tokenWords} left`}
            className={`flex w-12 flex-col items-center gap-0.5 rounded-lg py-1.5 text-xs font-semibold transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.06] ${
              tokens <= 0 ? "text-red-600 dark:text-red-400" : ""
            }`}
          >
            <Coins size={17} className={tokens <= 0 ? undefined : "text-brand-500"} />
            {tokens}
          </Link>
          <button
            type="button"
            data-profile-trigger
            aria-label="Account"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            onClick={toggleMenu}
            className={`rounded-full outline-offset-2 transition-shadow focus-visible:outline-2 focus-visible:outline-brand-500 ${
              menuOpen
                ? "ring-2 ring-black/25 ring-offset-2 ring-offset-white dark:ring-white/40 dark:ring-offset-[var(--color-surface-dark-muted)]"
                : "hover:ring-2 hover:ring-black/10 hover:ring-offset-2 hover:ring-offset-white dark:hover:ring-white/20 dark:hover:ring-offset-[var(--color-surface-dark-muted)]"
            }`}
          >
            <Avatar name={userName} className="h-9 w-9 text-sm" />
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
        <Link
          href="/dashboard/billing#plans"
          aria-label={`${tokenWords} left. Get more`}
          className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${edge} ${
            tokens <= 0 ? "text-red-600 dark:text-red-400" : ""
          }`}
        >
          <Coins size={14} className={tokens <= 0 ? undefined : "text-brand-500"} />
          {tokenWords}
        </Link>
      </header>

      {/* The page */}
      <div className="flex min-h-dvh min-w-0 flex-col pb-[calc(4.25rem+env(safe-area-inset-bottom))] pt-14 lg:pb-0 lg:pl-[72px] lg:pt-0">
        <main className="mx-auto w-full max-w-[1120px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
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
