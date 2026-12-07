"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useWorkspaceTheme, type WorkspaceMode } from "./workspace-theme";

const ORDER: WorkspaceMode[] = ["system", "light", "dark"];
const NAMES: Record<WorkspaceMode, string> = { system: "System", light: "Light", dark: "Dark" };
const ICONS = { system: Monitor, light: Sun, dark: Moon };

/* One button that steps through the three workspace modes. It stands in
   until the theme choice moves into the profile menu, where all three are
   visible at once. */
export function WorkspaceToggle() {
  const { mode, setMode } = useWorkspaceTheme();
  const next = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length];
  const Icon = ICONS[mode];

  return (
    <button
      type="button"
      aria-label={`Theme: ${NAMES[mode]}. Switch to ${NAMES[next]}`}
      title={`Theme: ${NAMES[mode]}`}
      onClick={() => setMode(next)}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-black/10 text-[var(--color-ink-muted)] transition-colors hover:bg-black/[0.04] hover:text-[var(--color-ink)] dark:border-white/10 dark:text-[var(--color-ink-dark-muted)] dark:hover:bg-white/[0.06] dark:hover:text-white"
    >
      <Icon size={15} />
    </button>
  );
}
