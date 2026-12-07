"use client";

import { useState, type FormEvent } from "react";
import { LogOut, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { UNREACHABLE } from "@/lib/go-to-stripe";
import { PLANS, type PlanId } from "@/lib/plans";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useDashboard } from "../dashboard-provider";
import { SectionHead } from "./frame";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";

const MIN_PASSWORD = 8;

/* Who the account belongs to and how they get into it: the name, the email
   it was opened with, the password, and the way out. */
export function AccountSettings() {
  const { demo } = useDashboard();
  return (
    <div className="flex flex-col gap-6">
      <SectionHead title="Account" />
      <Profile />
      {!demo && <Password />}
      {demo && <DemoControls />}
      <LogOutCard />
    </div>
  );
}

function Profile() {
  const { userName, email, demo, setUserName } = useDashboard();
  const toast = useToast();
  const [name, setName] = useState(userName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const clean = name.trim();
  const changed = clean !== userName.trim();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!clean) {
      setError("Enter your name to continue.");
      return;
    }
    setError("");

    // Nobody signed in: the name is only ever on this screen.
    const supabase = demo ? null : supabaseBrowser();
    if (!supabase) {
      setUserName(clean);
      toast("Profile saved");
      return;
    }

    setBusy(true);
    try {
      /* Straight to the customer's own row. The database lets an account
         change its own name and nothing else on the row: not the plan, not
         the tokens. See supabase/migrations/0003_lockdown.sql. */
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) {
        toast("Please sign in again.", "error");
        return;
      }
      const { error: failed } = await supabase
        .from("profiles")
        .update({ full_name: clean })
        .eq("id", auth.user.id);
      if (failed) {
        toast("Your name was not saved. Please try again.", "error");
        return;
      }
      setUserName(clean);
      setName(clean);
      toast("Profile saved");
    } catch {
      toast(UNREACHABLE, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-[15px] font-semibold">Profile</h2>
      <form onSubmit={save} noValidate className="mt-4 flex flex-col gap-4">
        <Field label="Full name" htmlFor="account-name" error={error || undefined}>
          <Input
            id="account-name"
            value={name}
            maxLength={80}
            autoComplete="name"
            invalid={Boolean(error)}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Email" htmlFor="account-email">
          <Input id="account-email" value={email} readOnly />
        </Field>
        <Button
          type="submit"
          variant="dark"
          className="self-end"
          loading={busy}
          disabled={!changed}
        >
          Save changes
        </Button>
      </form>
    </Card>
  );
}

/* Changing the password, or setting a first one.

   Someone who joined with an emailed code or with Google has never had a
   password, and nothing here needs to know that: giving the account a new
   one is the same request either way. The session is what proves who is
   asking, so the old password is not asked for. */
function Password() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "next" | "again"; message: string } | null>(null);

  const close = () => {
    setOpen(false);
    setNext("");
    setAgain("");
    setError(null);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (next.length < MIN_PASSWORD) {
      setError({ field: "next", message: "Please use a password of at least 8 characters." });
      return;
    }
    if (next !== again) {
      setError({ field: "again", message: "Those two passwords do not match." });
      return;
    }
    setError(null);

    const supabase = supabaseBrowser();
    if (!supabase) return;
    setBusy(true);
    try {
      const { error: failed } = await supabase.auth.updateUser({ password: next });
      if (failed) {
        const said = failed.message.toLowerCase();
        setError({
          field: "next",
          message: said.includes("different from the old")
            ? "That is already your password. Choose a different one."
            : said.includes("password should be") || said.includes("weak")
              ? "Please use a password of at least 8 characters."
              : said.includes("session") || said.includes("jwt")
                ? "Please log in again, then change your password."
                : "Your password was not changed. Please try again.",
        });
        return;
      }
      close();
      toast("Password changed");
    } catch {
      toast(UNREACHABLE, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">Password</h2>
          <p className={`mt-0.5 text-[13px] ${muted}`}>
            Log in with a password as well as an emailed code.
          </p>
        </div>
        {!open && (
          <Button variant="secondary" onClick={() => setOpen(true)}>
            Change password
          </Button>
        )}
      </div>

      {open && (
        <form onSubmit={save} noValidate className="mt-5 flex flex-col gap-4">
          <Field
            label="New password"
            htmlFor="account-password"
            hint="At least 8 characters"
            error={error?.field === "next" ? error.message : undefined}
          >
            <Input
              id="account-password"
              type="password"
              value={next}
              autoComplete="new-password"
              autoFocus
              invalid={error?.field === "next"}
              onChange={(e) => setNext(e.target.value)}
            />
          </Field>
          <Field
            label="Confirm new password"
            htmlFor="account-password-again"
            error={error?.field === "again" ? error.message : undefined}
          >
            <Input
              id="account-password-again"
              type="password"
              value={again}
              autoComplete="new-password"
              invalid={error?.field === "again"}
              onChange={(e) => setAgain(e.target.value)}
            />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="dark" loading={busy}>
              Save password
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}

/* Only where nobody is signed in and the plan is pretend. A real account
   never sees these: its plan is what it has paid for. */
function DemoControls() {
  const { plan, setPlan, resetDemo } = useDashboard();
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-[15px] font-semibold">Demo controls</h2>
      <p className={`mt-0.5 text-[13px] ${muted}`}>
        For client review only: simulate a plan to see how gating changes.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <select
          aria-label="Plan"
          value={plan}
          onChange={(e) => setPlan(e.target.value as PlanId)}
          className="h-10 rounded-lg border border-black/15 bg-white px-3 text-base font-medium outline-none focus:border-[var(--color-ink)] dark:border-white/15 dark:bg-[var(--color-surface-dark-card)] dark:focus:border-white sm:text-sm"
        >
          {PLANS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · ${p.price}/mo
            </option>
          ))}
        </select>
        <Button variant="secondary" onClick={resetDemo}>
          <RotateCcw size={13} />
          Reset demo data
        </Button>
      </div>
    </Card>
  );
}

function LogOutCard() {
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">Log out</h2>
          <p className={`mt-0.5 text-[13px] ${muted}`}>Sign out of AdMultiply on this device.</p>
        </div>
        {/* A POST, so no other site can sign someone out with an image tag. */}
        <form action="/auth/signout" method="post">
          <Button type="submit" variant="secondary">
            <LogOut size={14} />
            Log out
          </Button>
        </form>
      </div>
    </Card>
  );
}
