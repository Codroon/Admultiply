"use client";

import { useCallback, useSyncExternalStore } from "react";

/* Whether the sidebar is open to its full width.

   Slim is the default and needs nothing stored. A customer who opens it has
   said how they like their workspace, so the choice is kept on the device
   and is there again on the next visit.

   The server cannot read localStorage, so the shell carries a one line
   script that sets `data-sidebar` before anything is painted, and the value
   is read through useSyncExternalStore so React lands on what the script
   already set. The layout itself is CSS reading that attribute (the `wide:`
   variant in globals.css), which is why nothing jumps on load. */

const KEY = "admultiply-sidebar";

/* Sent with every dashboard page, so as small as it can be. It must agree
   with `KEY` and with what `write` stores. */
export const SIDEBAR_BOOT = `try{if(localStorage.getItem("${KEY}")==="open")document.currentScript.parentElement.dataset.sidebar="open"}catch(e){}`;

const listeners = new Set<() => void>();
let cached: boolean | null = null;

function readStored(): boolean {
  try {
    return localStorage.getItem(KEY) === "open";
  } catch {
    return false;
  }
}

function getSnapshot(): boolean {
  cached ??= readStored();
  return cached;
}

const getServerSnapshot = () => false;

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

function write(open: boolean) {
  cached = open;
  try {
    // Slim is the absence of a choice, so it is stored as nothing.
    if (open) localStorage.setItem(KEY, "open");
    else localStorage.removeItem(KEY);
  } catch {}
  listeners.forEach((l) => l());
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

export function useSidebar(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const setOpen = useCallback((next: boolean) => write(next), []);
  return [open, setOpen];
}
