/* Asking for a cut to be made again.

   Quick actions, rather than a bare text box. People don't know what to ask
   for, and free text alone invites requests we can't meet ("add my logo").
   These six map onto how the director actually chooses lines. Keys must
   match REFINE_INTENTS in spike/director.py.

   Kept apart from the dashboard's state so the results screen can be shown
   anywhere, the landing page included, without bringing that state with it. */
export const REFINE_INTENTS = [
  { id: "different_opening", label: "Start somewhere else" },
  { id: "shorter", label: "Make it shorter" },
  { id: "longer", label: "Make it longer" },
  { id: "more_product", label: "More of the product" },
  { id: "different_ending", label: "Different ending" },
  { id: "simpler", label: "Keep it simpler" },
] as const;

export const MAX_REFINES = 3;
