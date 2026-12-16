"use client";

import { Check } from "lucide-react";
import { useTheme } from "next-themes";
import { Card } from "@/components/ui/card";
import { useFromServer } from "../sidebar-state";
import { SectionHead } from "./frame";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

type Mode = "system" | "light" | "dark";

const MODES: { value: Mode; label: string; note: string }[] = [
  { value: "system", label: "System", note: "Same as your device" },
  { value: "light", label: "Light", note: "Always light" },
  { value: "dark", label: "Dark", note: "Always dark" },
];

/* Light, dark, or whatever the device is set to, which is where everyone
   starts. The choice is for the whole site in this browser and not only for
   the dashboard, so the login and the pages around it always match.

   Real radio buttons under the pictures: one tab stop, and the arrow keys
   move the choice. */
export function AppearanceSettings() {
  const { theme, setTheme } = useTheme();
  // The server cannot know the choice. Nothing is marked until the browser
  // can say, rather than marking the wrong one and then moving it.
  const fromServer = useFromServer();
  const mode: Mode | null = fromServer
    ? null
    : theme === "light" || theme === "dark"
      ? theme
      : "system";

  return (
    <div className="flex flex-col gap-6">
      <SectionHead title="Appearance" />
      <Card className="p-5 sm:p-6">
        <fieldset>
          <legend className="text-[15px] font-semibold">Theme</legend>
          <div className="mt-4 grid grid-cols-3 gap-3 sm:gap-4">
            {MODES.map((m) => (
              <label key={m.value} className="group cursor-pointer">
                <input
                  type="radio"
                  name="theme"
                  value={m.value}
                  checked={mode === m.value}
                  onChange={() => setTheme(m.value)}
                  className="peer sr-only"
                />
                <span className="relative block aspect-[4/3] overflow-hidden rounded-lg ring-1 ring-black/[0.12] transition-shadow group-hover:ring-black/30 peer-checked:ring-2 peer-checked:ring-[var(--color-ink)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-brand-500 dark:ring-white/[0.14] dark:group-hover:ring-white/40 dark:peer-checked:ring-white">
                  <Picture mode={m.value} />
                </span>
                <span className="mt-2.5 flex items-center gap-1.5 text-sm font-medium">
                  {m.label}
                  {mode === m.value && <Check size={14} strokeWidth={2.5} aria-hidden />}
                </span>
                <span className={`mt-0.5 block text-xs ${muted}`}>{m.note}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </Card>
    </div>
  );
}

/* The dashboard in miniature. System is the two of them cut corner to
   corner. These colours are written out because each picture has to keep its
   own whichever theme is on. */
function Picture({ mode }: { mode: Mode }) {
  if (mode !== "system") return <Screen dark={mode === "dark"} />;
  return (
    <>
      <Screen />
      <span
        aria-hidden
        className="absolute inset-0"
        style={{ clipPath: "polygon(100% 0, 100% 100%, 0 100%)" }}
      >
        <Screen dark />
      </span>
    </>
  );
}

function Screen({ dark = false }: { dark?: boolean }) {
  const c = dark
    ? { page: "#0a0a0a", panel: "#161616", edge: "#2b2b2b", strong: "#d9d9d9", soft: "#3a3a3a" }
    : { page: "#f6f6f4", panel: "#ffffff", edge: "#e2e2de", strong: "#262626", soft: "#d5d5d0" };
  return (
    <svg viewBox="0 0 120 90" aria-hidden className="absolute inset-0 h-full w-full">
      <rect width="120" height="90" fill={c.page} />
      <rect width="15" height="90" fill={c.panel} />
      <path d="M15 0v90" stroke={c.edge} strokeWidth="0.75" />
      <circle cx="7.5" cy="10" r="2.6" fill="#f97316" />
      <rect x="4.5" y="22" width="6" height="6" rx="1.6" fill={c.soft} />
      <rect x="4.5" y="33" width="6" height="6" rx="1.6" fill={c.soft} />
      <rect x="28" y="14" width="42" height="5" rx="2.5" fill={c.strong} />
      <rect x="28" y="26" width="79" height="27" rx="3.5" fill={c.panel} stroke={c.edge} strokeWidth="0.75" />
      <rect x="55" y="36.5" width="25" height="6" rx="2" fill={c.soft} />
      <rect x="28" y="61" width="23" height="40" rx="3" fill={c.panel} stroke={c.edge} strokeWidth="0.75" />
      <rect x="56" y="61" width="23" height="40" rx="3" fill={c.panel} stroke={c.edge} strokeWidth="0.75" />
      <rect x="84" y="61" width="23" height="40" rx="3" fill={c.panel} stroke={c.edge} strokeWidth="0.75" />
    </svg>
  );
}
