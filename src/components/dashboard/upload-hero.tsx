"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useToast } from "@/components/ui/toast";
import { MAX_SECONDS, MIN_SECONDS } from "@/lib/clips";
import { useDashboard } from "./dashboard-provider";
import { UploadBox } from "./upload-box";
import { UploadConfirm } from "./upload-confirm";

const ACCEPTED = ["video/mp4", "video/quicktime", "video/x-msvideo"];
const PROBE_MS = 8000;

type Picked = {
  file: File;
  /** Kept alive so the confirm step can show the video, not just its name. */
  url: string;
  /** 0 when this browser cannot open the file. The pipeline measures it. */
  duration: number;
  width: number;
  height: number;
};

const fmtDuration = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const fmtSize = (b: number) => `${(b / (1024 * 1024)).toFixed(1)} MB`;

/* The upload, from choosing a file to committing a token. It owns the file
   input, the checks on what was chosen and the confirm step; the box it
   shows first is UploadBox, which is only what it looks like. */
export function UploadHero({
  returning = false,
  calling = 0,
}: {
  /** The customer has uploaded before. */
  returning?: boolean;
  /** Passed through to the box, to replay its highlight. */
  calling?: number;
}) {
  const { tokens, hd, startJob, openUpgrade, openPlans } = useDashboard();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Off by default: most ads already carry burned-in captions, and stacking
  // ours on top looks broken. The customer knows their own video; we don't
  // try to detect it. Paid feature, like HD downloads.
  const [captions, setCaptions] = useState(false);

  /* The preview URL outlives the metadata probe now, so it has to be released
     by hand when it is replaced, submitted, or the screen goes away. Held in a
     ref rather than read back out of state, because a state updater can run
     twice in development and revoking a URL that is still on screen would
     blank the preview. */
  const previewUrl = useRef<string | null>(null);

  const releasePreview = () => {
    if (previewUrl.current) {
      URL.revokeObjectURL(previewUrl.current);
      previewUrl.current = null;
    }
  };

  useEffect(() => releasePreview, []);

  const inspect = (file: File) => {
    setError(null);
    if (!ACCEPTED.includes(file.type) && !/\.(mp4|mov|avi)$/i.test(file.name)) {
      setError("That format isn't supported. Please upload an MP4, MOV or AVI.");
      return;
    }
    /* Read the length and the shape from the file, if this browser can.

       It often cannot, and that says nothing about the video: no browser opens
       an AVI, and a phone's HEVC recording opens on that phone and not on many
       laptops. Those used to be turned away here with "We couldn't read that
       file", though the pipeline reads them all. Now they go ahead without a
       preview. The pipeline does the same checks on what arrives, and a file
       it refuses costs no token. */
    const url = URL.createObjectURL(file);
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.muted = true;
    let settled = false;
    const settle = (duration: number, videoWidth: number, videoHeight: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(patience);
      // The pipeline allows the same: a "90 second" export is often 90.03,
      // and a "15 second" one 14.9.
      const long = duration > MAX_SECONDS + 1;
      const short = duration > 0 && duration < MIN_SECONDS - 0.5;
      if (long || short) {
        URL.revokeObjectURL(url);
        setError(
          `This video is ${fmtDuration(duration)}. ` +
            (long
              ? `The maximum is ${MAX_SECONDS} seconds, so trim it and try again.`
              : `The minimum is ${MIN_SECONDS} seconds.`)
        );
        return;
      }
      releasePreview();
      previewUrl.current = url;
      setPicked({ file, url, duration, width: videoWidth, height: videoHeight });
    };
    const patience = setTimeout(() => settle(0, 0, 0), PROBE_MS);
    probe.onloadedmetadata = () =>
      settle(
        Number.isFinite(probe.duration) ? probe.duration : 0,
        probe.videoWidth,
        probe.videoHeight
      );
    probe.onerror = () => settle(0, 0, 0);
    probe.src = url;
  };

  const submit = () => {
    if (!picked) return;
    // Out of tokens is a question of which plan, so it opens the plans. The
    // paywall modal is about hi res downloads and would be the wrong answer.
    if (tokens <= 0) {
      openPlans();
      return;
    }
    const res = startJob(
      picked.file,
      { duration: picked.duration ? fmtDuration(picked.duration) : "", seconds: picked.duration },
      { captions: hd && captions }
    );
    if (res === "ok") {
      // startJob makes its own objectURL for the job, so this one is done with.
      releasePreview();
      setPicked(null);
      toast("Upload started, 1 token held", "info");
    }
  };

  const dragProps = {
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave: () => setDragging(false),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const f = e.dataTransfer.files?.[0];
      if (f) inspect(f);
    },
  };

  return (
    <section>
      <input
        ref={inputRef}
        type="file"
        accept=".mp4,.mov,.avi,video/mp4,video/quicktime"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) inspect(f);
          e.target.value = "";
        }}
      />

      {picked ? (
        <UploadConfirm
          picked={picked}
          hd={hd}
          captions={captions}
          tokens={tokens}
          onToggleCaptions={() => setCaptions((c) => !c)}
          onUpgrade={openUpgrade}
          onReplace={() => inputRef.current?.click()}
          onSubmit={submit}
          fmtDuration={fmtDuration}
          fmtSize={fmtSize}
        />
      ) : (
        <UploadBox
          dragging={dragging}
          returning={returning}
          tokens={tokens}
          calling={calling}
          onPick={() => inputRef.current?.click()}
          onGetMore={openPlans}
          {...dragProps}
        />
      )}

      {error && (
        <motion.p
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-3 text-center text-xs font-medium text-red-500"
        >
          {error}
        </motion.p>
      )}
    </section>
  );
}
