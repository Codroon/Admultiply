"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

/* The workspace follows the customer's device until they say otherwise.

   Three modes: `system` (the default, light or dark with the device),
   `light` and `dark`. The choice is scoped to the dashboard and is not the
   site-wide theme. The marketing pages are light first, and a customer who
   picks dark for their workspace has not asked for the landing page to
   change the next time they see it. The dark variant in globals.css knows
   the three wrapper classes, so putting one on the shell's own root is
   enough to switch everything inside it.

   Nothing has to run for the default. `system` is a media query in CSS, so
   the server sends `ws-system` and the browser paints the right one at once.

   An explicit choice lives in localStorage, which the server cannot read.
   Two things keep that from flashing the wrong theme on load:

     1. the wrapper carries a one line script that runs as the browser
        parses it, before anything is painted, and swaps the class
     2. the mode is read through useSyncExternalStore, so React hydrates
        with what the server sent and then moves to the stored choice in the
        same pass, landing on the class the script already set */

const KEY = "admultiply-workspace-mode";

export type WorkspaceMode = "system" | "light" | "dark";

const parse = (v: string | null): WorkspaceMode =>
  v === "light" || v === "dark" ? v : "system";

/* Kept as a string and as small as it can be: it is sent with every
   dashboard page. It must agree with `parse` and `KEY` above. */
const BOOT = `try{var m=localStorage.getItem("${KEY}");if(m==="light"||m==="dark"){var c=document.currentScript.parentElement.classList;c.remove("ws-system");c.add("ws-"+m)}}catch(e){}`;

const listeners = new Set<() => void>();

/* getSnapshot runs on every render, so the value is cached and only
   invalidated when we write it or another tab does. */
let cached: WorkspaceMode | null = null;

function readStored(): WorkspaceMode {
  try {
    return parse(localStorage.getItem(KEY));
  } catch {
    return "system";
  }
}

function getSnapshot(): WorkspaceMode {
  cached ??= readStored();
  return cached;
}

// What the server renders, and what nothing stored means.
const getServerSnapshot = (): WorkspaceMode => "system";

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      cached = null;
      onChange();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/* Change the mode without animating it.

   next-themes does this for the site theme and the workspace choice is ours,
   so it needs the same treatment: kill every transition for the one frame the
   class changes, then restore them. Without it the switch animates every
   transitioning element in the workspace at once and feels like lag. */
function write(next: WorkspaceMode) {
  let killer: HTMLStyleElement | null = null;
  try {
    killer = document.createElement("style");
    killer.appendChild(
      document.createTextNode(
        "*,*::before,*::after{transition:none!important;animation-duration:0s!important}"
      )
    );
    document.head.appendChild(killer);
  } catch {}

  cached = next;
  try {
    // `system` is the absence of a choice, so it is stored as nothing.
    if (next === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {}
  listeners.forEach((l) => l());

  if (killer) {
    const el = killer;
    requestAnimationFrame(() => {
      // Reading a layout property forces the new styles to apply before the
      // override is lifted, otherwise the browser may batch them together and
      // animate anyway.
      void window.getComputedStyle(document.body).opacity;
      requestAnimationFrame(() => el.remove());
    });
  }
}

type Ctx = { mode: WorkspaceMode; setMode: (m: WorkspaceMode) => void };

const WorkspaceThemeContext = createContext<Ctx | null>(null);

export function WorkspaceThemeProvider({ children }: { children: ReactNode }) {
  const mode = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const setMode = useCallback((m: WorkspaceMode) => write(m), []);
  const value = useMemo(() => ({ mode, setMode }), [mode, setMode]);

  return (
    <WorkspaceThemeContext.Provider value={value}>
      {children}
    </WorkspaceThemeContext.Provider>
  );
}

export function useWorkspaceTheme() {
  const ctx = useContext(WorkspaceThemeContext);
  if (!ctx) {
    throw new Error("useWorkspaceTheme must be used inside WorkspaceThemeProvider");
  }
  return ctx;
}

/* True on the server and while React is hydrating what the server sent,
   false for anything rendered in the browser afterwards. */
const never = () => () => {};
export const useFromServer = () =>
  useSyncExternalStore(
    never,
    () => false,
    () => true
  );

/* The element that actually carries the class. Everything in the dashboard,
   shell, modal, toasts, renders inside it, and nothing here uses a portal, so
   one wrapper covers the whole workspace.

   The class is `ws-system`, `ws-light` or `ws-dark`, never plain `dark`. The
   `ws-` prefix keeps it from colliding with the `light` class next-themes
   puts on <html>; see the dark variant in globals.css.

   It also has to restate the base text and background colours. Globally those
   come from a `.dark body` rule, and `body` is an *ancestor* of this div, so
   scoping the class here means that rule no longer matches and every element
   that was relying on inheriting its colour would stay near-black on
   near-black. Setting them here gives the subtree its own root to inherit
   from.

   The script is only in what the server sends. React does not run a script
   it creates in the browser, and by then the stored choice is already what
   this renders with. `suppressHydrationWarning` is for the class the script
   may have swapped before React arrived. */
export function WorkspaceSurface({ children }: { children: ReactNode }) {
  const { mode } = useWorkspaceTheme();
  const fromServer = useFromServer();
  return (
    <div
      suppressHydrationWarning
      className={`ws-${mode} bg-[var(--color-canvas)] text-[var(--color-ink)] dark:bg-[var(--color-canvas-dark)] dark:text-[var(--color-ink-dark)]`}
    >
      {fromServer && <script dangerouslySetInnerHTML={{ __html: BOOT }} />}
      {children}
    </div>
  );
}
