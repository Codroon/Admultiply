import type { Job, Stage, Variation } from "@/components/dashboard/dashboard-provider";

/* What the dashboard on the landing page shows.

   None of it is written for the page. One ad was uploaded to the live
   product from a test account on 8 December 2026, and these are the words
   the product gave back: what it decided the ad sells, the kind of ad it is,
   and the three cuts with the name and the reason it gave each one. The
   pictures in /public/product/demo are stills from those three cuts, and
   source.mp4 is the first nine seconds of the ad, small and silent.

   To show a different ad: upload it, copy the words from the results screen
   into here, and replace the five files in that folder. */

const FILE = "winning-ad.mp4";
const DIR = "/product/demo";

const CUTS = [
  {
    strategy: "Problem → Solution",
    label: "Collagen Concerns Solved",
    blurb: "A woman shares her collagen struggles and reveals a delicious solution.",
    duration: "0:15",
  },
  {
    strategy: "How it works",
    label: "Delicious Collagen Solution",
    blurb: "A woman shares her journey to rejuvenate with Numos Firm Collagen gummies.",
    duration: "0:19",
  },
  {
    strategy: "Social proof",
    label: "Real Results with Numos Collagen",
    blurb:
      "A woman reveals her struggles and shares how Numos Collagen transformed her health and confidence.",
    duration: "0:14",
  },
] as const;

/** The account the picture is drawn for. */
export const DEMO_USER = "Johnathan";

/** The file as the upload box holds it before the button is pressed. */
export const DEMO_FILE = {
  name: FILE,
  size: 4_198_014,
  url: `${DIR}/source.mp4`,
  duration: 35,
  width: 464,
  height: 832,
};

type CutState = Variation["status"];

/* A job at one moment of its life. `named` is whether the three angles have
   been chosen yet; `cuts` says how far each one has got. */
function jobAt({
  stage,
  substatus,
  understood,
  named,
  cuts,
  downloaded = [],
}: {
  stage: Stage;
  substatus: string;
  understood: boolean;
  named: boolean;
  cuts: [CutState, CutState, CutState];
  downloaded?: number[];
}): Job {
  return {
    id: "demo",
    fileName: FILE,
    sourceUrl: `${DIR}/source.mp4`,
    sourcePoster: `${DIR}/source.jpg`,
    duration: "0:35",
    category: understood ? "Testimonial" : "",
    product: understood ? "Numos Firm Collagen gummies" : null,
    stage,
    substatus,
    note: "",
    createdAt: Date.UTC(2026, 11, 8, 9, 0),
    variations: CUTS.map((c, i) => {
      const poster = `${DIR}/cut-${i + 1}.jpg`;
      return {
        id: `demo_v${i}`,
        label: named ? c.label : "",
        strategy: named ? c.strategy : "",
        blurb: named ? c.blurb : "",
        // The window is a picture: nothing in it plays, so no file is named.
        src: "",
        poster,
        duration: c.duration,
        status: cuts[i],
        downloaded: downloaded.includes(i),
        versions: [
          {
            n: 1,
            title: c.label,
            logline: c.blurb,
            src: "",
            poster,
            duration: c.duration,
            instruction: null,
          },
        ],
        active: 0,
        refinesUsed: 0,
      };
    }),
  };
}

const DONE: [CutState, CutState, CutState] = ["ready", "ready", "ready"];

/* One thing the window can show. */
export type Scene =
  | { kind: "upload"; dragging: boolean; tokens: number }
  | { kind: "confirm"; tokens: number }
  | { kind: "working"; job: Job; tokens: number }
  | { kind: "results"; job: Job; tokens: number; pick: number }
  | { kind: "library"; job: Job; tokens: number; pick: number };

/* The whole story, in order: eleven moments, grouped under the four steps
   the page names. Scrolling through the section walks this list. */
export const FRAMES: { step: number; scene: Scene }[] = [
  // Upload
  { step: 0, scene: { kind: "upload", dragging: false, tokens: 5 } },
  { step: 0, scene: { kind: "upload", dragging: true, tokens: 5 } },
  { step: 0, scene: { kind: "confirm", tokens: 5 } },

  // Analyse
  {
    step: 1,
    scene: {
      kind: "working",
      tokens: 4,
      job: jobAt({
        stage: "analyzing",
        substatus: "Watching the footage…",
        understood: false,
        named: false,
        cuts: ["pending", "pending", "pending"],
      }),
    },
  },
  {
    step: 1,
    scene: {
      kind: "working",
      tokens: 4,
      job: jobAt({
        stage: "planning",
        substatus: "Understanding the story…",
        understood: true,
        named: false,
        cuts: ["pending", "pending", "pending"],
      }),
    },
  },
  {
    step: 1,
    scene: {
      kind: "working",
      tokens: 4,
      job: jobAt({
        stage: "planning",
        substatus: "Writing three storylines…",
        understood: true,
        named: true,
        cuts: ["pending", "pending", "pending"],
      }),
    },
  },

  // Generate
  {
    step: 2,
    scene: {
      kind: "working",
      tokens: 4,
      job: jobAt({
        stage: "rendering",
        substatus: "Cutting your three micro-ads…",
        understood: true,
        named: true,
        cuts: ["rendering", "rendering", "rendering"],
      }),
    },
  },
  {
    step: 2,
    scene: {
      kind: "working",
      tokens: 4,
      job: jobAt({
        stage: "rendering",
        substatus: "2 of 3 cuts ready…",
        understood: true,
        named: true,
        cuts: ["ready", "ready", "rendering"],
      }),
    },
  },
  {
    step: 2,
    scene: {
      kind: "results",
      tokens: 4,
      pick: 0,
      job: jobAt({ stage: "ready", substatus: "", understood: true, named: true, cuts: DONE }),
    },
  },

  // Launch
  {
    step: 3,
    scene: {
      kind: "library",
      tokens: 4,
      pick: 1,
      job: jobAt({ stage: "ready", substatus: "", understood: true, named: true, cuts: DONE }),
    },
  },
  {
    step: 3,
    scene: {
      kind: "library",
      tokens: 4,
      pick: 2,
      job: jobAt({
        stage: "ready",
        substatus: "",
        understood: true,
        named: true,
        cuts: DONE,
        downloaded: [1, 2],
      }),
    },
  },
];

/** The one moment that stands for each step where the page does not move. */
export const STILLS = [0, 5, 8, 10] as const;
