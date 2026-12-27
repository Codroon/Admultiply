"use client";

import type { DragEvent } from "react";
import { Coins, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MAX_SECONDS, MIN_SECONDS } from "@/lib/clips";

/* The upload box.

   One large box that is plainly the thing to use on this screen: a dashed
   edge that says "drop a file here", a line that says what to do, the two
   rules a video has to meet, and the only orange button on the page. Under
   it, what an upload costs and how many are left.

   It knows nothing about the dashboard. Everything it shows comes in through
   props, so the landing page can stand the same box up with numbers of its
   own.

   The whole box takes a click and a drop. The button inside is a real button
   so the keyboard has something to land on; a click on it is not also
   counted as a click on the box. */
export function UploadBox({
  dragging,
  returning,
  tokens,
  calling = 0,
  onPick,
  onGetMore,
  onDragOver,
  onDragLeave,
  onDrop,
}: {
  dragging: boolean;
  /** They have uploaded before, so the line asks for another one. */
  returning: boolean;
  tokens: number;
  /** Goes up by one each time something sends the customer here, which
      replays the highlight. Zero means not now: whoever raises it puts it
      back, or the box would light up again every time it came back on
      screen. */
  calling?: number;
  onPick: () => void;
  /** Where "Get more" leads when the tokens have run out. */
  onGetMore: () => void;
  onDragOver: (e: DragEvent) => void;
  onDragLeave: () => void;
  onDrop: (e: DragEvent) => void;
}) {
  const none = tokens <= 0;

  return (
    <div
      id="upload-box"
      onClick={onPick}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      className={`group relative cursor-pointer rounded-2xl border border-dashed transition-colors duration-200 ${
        dragging
          ? "border-brand-500 bg-brand-500/[0.06]"
          : "border-black/25 bg-white hover:border-black/45 dark:border-white/20 dark:bg-[var(--color-surface-dark-card)] dark:hover:border-white/40"
      }`}
    >
      {calling > 0 && (
        <span
          key={calling}
          aria-hidden
          className="box-call pointer-events-none absolute -inset-px rounded-2xl"
        />
      )}

      <div className="flex flex-col items-center px-5 pb-10 pt-11 text-center sm:pb-12 sm:pt-12">
        <span
          className={`flex h-12 w-12 items-center justify-center rounded-xl transition-colors duration-200 ${
            dragging
              ? "bg-brand-500 text-white"
              : "bg-black/[0.05] text-[var(--color-ink)] group-hover:bg-black/[0.08] dark:bg-white/[0.08] dark:text-white dark:group-hover:bg-white/[0.12]"
          }`}
        >
          <Upload size={22} strokeWidth={1.9} />
        </span>

        <p className="mt-5 text-xl font-semibold tracking-[-0.015em] sm:text-2xl">
          {dragging
            ? "Drop it, we'll take it from here"
            : returning
              ? "Multiply another ad"
              : "Upload your ad"}
        </p>
        <p className="mt-2 text-sm text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
          Video formats supported: MP4, MOV or AVI.{" "}
          <span className="whitespace-nowrap">
            {MIN_SECONDS} to {MAX_SECONDS} seconds
          </span>
        </p>

        <Button
          id="upload-choose"
          size="lg"
          className="mt-7"
          onClick={(e) => {
            e.stopPropagation();
            onPick();
          }}
        >
          <Upload size={16} />
          Choose your video
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-dashed border-black/15 px-5 py-3 text-xs text-[var(--color-ink-muted)] dark:border-white/15 dark:text-[var(--color-ink-dark-muted)]">
        <span className="inline-flex items-center gap-1.5">
          <Coins size={13} className="text-brand-500" />1 token = 3 variations
        </span>
        {none ? (
          <span className="inline-flex items-center gap-2">
            <span className="font-medium text-red-600 dark:text-red-400">No tokens left</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onGetMore();
              }}
              className="font-medium text-[var(--color-ink)] underline underline-offset-2 dark:text-white"
            >
              Get more
            </button>
          </span>
        ) : (
          <span>
            {tokens} token{tokens === 1 ? "" : "s"} left
          </span>
        )}
      </div>
    </div>
  );
}
