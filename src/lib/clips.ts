/* How long an ad may be, and how many cuts come out of it.

   The pipeline decides all three. They are repeated here so a video that
   cannot be used is turned away before it is uploaded, and so the screens can
   say how many cuts to expect. A test in spike/test_cutting.py reads this file
   and fails when the two stop agreeing. */
export const MIN_SECONDS = 15;
export const MAX_SECONDS = 90;
export const THREE_FROM_SECONDS = 24;

/** How many cuts an ad of this length is meant to give. Nothing, or 0, is a
    length nobody knows yet, and most ads give three. */
export const cutsFor = (seconds?: number | null) =>
  seconds && seconds < THREE_FROM_SECONDS ? 2 : 3;

/** A small count, as it is written in a sentence. */
export const inWords = (n: number) => ["no", "one", "two", "three"][n] ?? String(n);
