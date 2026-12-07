"use client";

/* The admin's data, as the server read it for this page load, and the
   things staff can change.

   The snapshot comes from src/lib/admin-data.ts through the admin layout.
   Each action is a server action (src/app/admin/actions.ts) that checks the
   caller is staff, writes to the database and refreshes the page, so what is
   on screen afterwards is the database's own answer and never a guess made
   in the browser. */

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useToast } from "@/components/ui/toast";
import type { AdminSnapshot } from "@/lib/admin-types";
import {
  adjustTokens as adjustTokensAction,
  refundJob as refundJobAction,
  retryJob as retryJobAction,
  setFeedbackHidden as setFeedbackHiddenAction,
  setFeedbackStatus as setFeedbackStatusAction,
  setSuspended as setSuspendedAction,
} from "@/app/admin/actions";

type Ctx = AdminSnapshot & {
  /** "" on the admin's own address, "/admin" on the main site. */
  base: string;
  href: (path: string) => string;
  /** The customer site, "" when it is this same address. */
  customerSite: string;
  /** An action is on its way to the server. */
  busy: boolean;

  adjustTokens: (userId: string, delta: number, note: string) => void;
  setSuspended: (userId: string, suspended: boolean) => void;
  retryJob: (jobId: string) => void;
  refundToken: (jobId: string, note?: string) => void;
  setFeedbackStatus: (postId: string, status: string) => void;
  setFeedbackHidden: (postId: string, hidden: boolean) => void;

  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
};

const AdminContext = createContext<Ctx | null>(null);

export const useAdmin = () => {
  const ctx = useContext(AdminContext);
  if (!ctx) throw new Error("useAdmin outside provider");
  return ctx;
};

export function AdminProvider({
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
  const toast = useToast();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [busy, start] = useTransition();

  const run = useCallback(
    (work: () => Promise<{ ok: boolean; message: string }>) => {
      start(async () => {
        try {
          const r = await work();
          toast(r.message, r.ok ? "success" : "error");
        } catch {
          toast("That did not go through. Check your connection and try again.", "error");
        }
      });
    },
    [toast]
  );

  const adjustTokens = useCallback(
    (userId: string, delta: number, note: string) => run(() => adjustTokensAction(userId, delta, note)),
    [run]
  );
  const setSuspended = useCallback(
    (userId: string, suspended: boolean) => run(() => setSuspendedAction(userId, suspended)),
    [run]
  );
  const retryJob = useCallback((jobId: string) => run(() => retryJobAction(jobId)), [run]);
  const refundToken = useCallback(
    (jobId: string, note = "") => run(() => refundJobAction(jobId, note)),
    [run]
  );

  const setFeedbackStatus = useCallback(
    (postId: string, status: string) => run(() => setFeedbackStatusAction(postId, status)),
    [run]
  );
  const setFeedbackHidden = useCallback(
    (postId: string, hidden: boolean) => run(() => setFeedbackHiddenAction(postId, hidden)),
    [run]
  );

  // Pages link by section ("/users?user=..."), and this puts the address's
  // prefix in front: none on the admin's own address, /admin on the main one.
  const href = useCallback(
    (path: string) => {
      if (!base) return path;
      if (path === "/") return base;
      if (path.startsWith("/?") || path.startsWith("/#")) return base + path.slice(1);
      return base + path;
    },
    [base]
  );

  const value = useMemo<Ctx>(
    () => ({
      ...snapshot,
      base,
      href,
      customerSite,
      busy,
      adjustTokens,
      setSuspended,
      retryJob,
      refundToken,
      setFeedbackStatus,
      setFeedbackHidden,
      paletteOpen,
      setPaletteOpen,
    }),
    [
      snapshot,
      base,
      href,
      customerSite,
      busy,
      adjustTokens,
      setSuspended,
      retryJob,
      refundToken,
      setFeedbackStatus,
      setFeedbackHidden,
      paletteOpen,
    ]
  );

  return <AdminContext.Provider value={value}>{children}</AdminContext.Provider>;
}
