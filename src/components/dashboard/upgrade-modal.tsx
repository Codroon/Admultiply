"use client";

import { Check, Lock } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { firstHdPlan } from "@/lib/plans";
import { useDashboard } from "./dashboard-provider";

/* Contextual paywall, opens only on intent (HD download click on a free
   tier). Names the exact capability being unlocked; the already-rendered
   assets un-gate on upgrade with no re-render and no token cost. */
export function UpgradeModal() {
  const { upgradeOpen, closeUpgrade, openPlans } = useDashboard();
  const entry = firstHdPlan();

  return (
    <Modal open={upgradeOpen} onClose={closeUpgrade} label="Unlock HD downloads">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-black/[0.05] dark:bg-white/[0.08]">
        <Lock size={16} />
      </span>

      <h2 className="title mt-4">Unlock HD downloads</h2>
      <p className="mt-2 text-sm leading-relaxed text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
        You&apos;ve discovered a paid feature. Upgrading unlocks HD,
        watermark-free downloads of{" "}
        <span className="font-medium text-[var(--color-ink)] dark:text-white">
          everything you&apos;ve already generated
        </span>{" "}
        with no extra tokens and no re-rendering.
      </p>

      <ul className="mt-5 space-y-2.5 border-t border-black/[0.08] pt-5 dark:border-white/[0.08]">
        {[
          "HD 1080p, watermark-free exports",
          "All current + future variations unlocked",
          "More monthly tokens to multiply more ads",
        ].map((f) => (
          <li key={f} className="flex items-start gap-2.5 text-sm">
            <Check size={15} strokeWidth={2.5} className="mt-0.5 shrink-0" />
            {f}
          </li>
        ))}
      </ul>

      <div className="mt-6 flex flex-col gap-2">
        <Button
          size="lg"
          className="w-full"
          onClick={() => {
            closeUpgrade();
            openPlans();
          }}
        >
          {`See plans, from $${entry.price}/mo`}
        </Button>
        <Button variant="ghost" size="md" onClick={closeUpgrade}>
          Keep low-res, watermarked videos
        </Button>
      </div>
    </Modal>
  );
}
