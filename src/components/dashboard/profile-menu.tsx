"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  LogOut,
  MessageSquare,
  Palette,
  Settings,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Meter } from "@/components/ui/meter";
import { Segmented } from "@/components/ui/segmented";
import { day } from "@/lib/dates";
import { getPlan, upgradeCta } from "@/lib/plans";
import { useDashboard } from "./dashboard-provider";
import { useWorkspaceTheme, type WorkspaceMode } from "./workspace-theme";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const row =
  "flex h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.07] lg:h-10";

const THEMES: { value: WorkspaceMode; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export function Avatar({ name, className = "" }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full bg-zinc-900 font-semibold uppercase text-white dark:bg-white dark:text-zinc-900 ${className}`}
    >
      {name.trim().charAt(0) || "A"}
    </span>
  );
}

/* Everything about the account in one place: the plan, the tokens and when
   they come back, the way to more of them, settings, the theme, and the way
   out.

   One panel, two shapes. Beside the rail on a desktop it is a small panel
   that opens from the avatar. On a phone the same panel is a sheet that
   rises from the bottom edge, where a thumb already is. It is the same
   element both times, so there is one place that holds focus and one place
   to close. */
export function ProfileMenu({
  open,
  onClose,
  trigger,
}: {
  open: boolean;
  onClose: () => void;
  /** Whatever opened it, so focus can go back there when it closes. */
  trigger: RefObject<HTMLElement | null>;
}) {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const opener = trigger.current;
    const node = panel.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element;
      // The opener closes it itself. Counting its click as "outside" would
      // close the menu on mousedown and open it again on the click.
      if (node?.contains(target) || target.closest("[data-profile-trigger]")) return;
      onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    node?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      // Only when focus is still in here. If the customer clicked somewhere
      // else to close it, that is where focus belongs.
      const at = document.activeElement;
      if (!at || at === document.body || node?.contains(at)) {
        opener?.focus({ preventScroll: true });
      }
    };
  }, [open, onClose, trigger]);

  if (!open) return null;

  return (
    <>
      {/* Only on a phone. Beside the rail the page stays in view and usable. */}
      <div
        aria-hidden
        onClick={onClose}
        className="fixed inset-0 z-[60] animate-[fade-in_0.2s_ease-out] bg-black/40 lg:hidden"
      />
      <div
        ref={panel}
        role="dialog"
        aria-label="Account"
        tabIndex={-1}
        className="fixed inset-x-0 bottom-0 z-[70] max-h-[88dvh] animate-[sheet-up_0.28s_cubic-bezier(0.22,1,0.36,1)] overflow-y-auto rounded-t-2xl bg-white p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-2xl outline-none dark:bg-[var(--color-surface-dark-card)] lg:inset-x-auto lg:bottom-4 lg:left-[84px] lg:w-[324px] wide:left-[260px] lg:animate-[pop-in_0.16s_ease-out] lg:rounded-xl lg:p-2 lg:shadow-xl lg:shadow-black/10 lg:ring-1 lg:ring-black/[0.08] dark:lg:shadow-black/40 dark:lg:ring-white/[0.1]"
      >
        <span
          aria-hidden
          className="mx-auto mb-2 block h-1 w-9 rounded-full bg-black/15 dark:bg-white/20 lg:hidden"
        />
        <MenuBody onNavigate={onClose} />
      </div>
    </>
  );
}

function MenuBody({ onNavigate }: { onNavigate: () => void }) {
  const { userName, email, plan, tokens, billing, openPlans } = useDashboard();
  const { mode, setMode } = useWorkspaceTheme();
  const current = getPlan(plan);
  const cta = upgradeCta(plan);

  /* The date the tokens come back. A subscriber's arrive with each payment;
     everyone else's refill a month after the last time they did. */
  const when =
    billing.subscribed && billing.periodEnd
      ? billing.endsAtPeriodEnd
        ? `Your plan ends on ${day(billing.periodEnd)}`
        : `Renews on ${day(billing.periodEnd)}`
      : billing.tokensRefillAt
        ? `Refills on ${day(billing.tokensRefillAt)}`
        : null;

  return (
    <>
      <Link
        href="/dashboard/settings/account"
        onClick={onNavigate}
        className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-black/[0.05] dark:hover:bg-white/[0.07]"
      >
        <Avatar name={userName} className="h-10 w-10 text-sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{userName}</span>
          <span className={`block truncate text-xs ${muted}`}>{current.name} plan</span>
        </span>
        <ChevronRight size={16} className={muted} />
      </Link>

      <div className="mt-1 rounded-lg bg-black/[0.04] p-3 dark:bg-white/[0.05]">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-[13px] font-medium">Tokens</p>
          <p className={`text-[13px] ${tokens <= 0 ? "font-medium text-red-600 dark:text-red-400" : muted}`}>
            {tokens} left
          </p>
        </div>
        <Meter
          value={tokens}
          max={Math.max(current.tokens, tokens)}
          label="Tokens left"
          className="mt-2.5"
        />
        {when && <p className={`mt-2 text-xs ${muted}`}>{when}</p>}
        {cta && (
          <Button
            size="sm"
            className="mt-3 w-full"
            onClick={() => {
              onNavigate();
              openPlans();
            }}
          >
            {cta}
            <ArrowUpRight size={13} />
          </Button>
        )}
      </div>

      <div className="mt-2 flex flex-col">
        <Link href="/dashboard/settings" onClick={onNavigate} className={row}>
          <Settings size={16} />
          Settings
        </Link>
        <div className="flex h-11 items-center justify-between gap-3 px-3 lg:h-10">
          <span className="flex items-center gap-2.5 text-sm font-medium">
            <Palette size={16} />
            Theme
          </span>
          <Segmented label="Theme" size="sm" value={mode} onChange={setMode} options={THEMES} />
        </div>
        <Link href="/dashboard/feedback" onClick={onNavigate} className={row}>
          <MessageSquare size={16} />
          Product feedback
        </Link>
      </div>

      <div className="mt-2 border-t border-black/[0.08] pt-2 dark:border-white/[0.08]">
        <p className={`truncate px-3 py-1.5 text-xs ${muted}`}>{email}</p>
        {/* A form, not an onClick, because signing out is a POST. A GET would
            let any other site sign someone out with an image tag, and a real
            form still works if the JavaScript has not loaded. */}
        <form action="/auth/signout" method="post">
          <MenuButton type="submit" icon={<LogOut size={16} />}>
            Log out
          </MenuButton>
        </form>
      </div>
    </>
  );
}

function MenuButton({
  icon,
  children,
  type = "button",
}: {
  icon: ReactNode;
  children: ReactNode;
  type?: "button" | "submit";
}) {
  return (
    <button type={type} className={row}>
      {icon}
      {children}
    </button>
  );
}
