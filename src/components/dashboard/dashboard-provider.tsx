"use client";

/* Data layer for the dashboard.

   Two modes, one contract. When NEXT_PUBLIC_PIPELINE_URL is set, uploads go to
   the FastAPI service in spike/api.py and clips come back as real files,
   revealed as each render lands. Without it, the provider simulates the
   pipeline so a build with no backend behind it still works.

   With an account, this file decides nothing that matters. It tells the
   pipeline who is asking, and the pipeline reads the plan, takes the token,
   and chooses which copy of each video this customer may have. The library
   is whatever the pipeline says it is, so it is the same on every device.
   The numbers held here are a mirror for drawing the screen with, and the
   server's answer replaces them whenever the two disagree.

   The screens don't know which mode they're in. That's the point. */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cutsFor } from "@/lib/clips";
import { getPlan, type PlanId } from "@/lib/plans";
import { MAX_REFINES, REFINE_INTENTS } from "@/lib/refine";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useToast } from "@/components/ui/toast";
import { playsMp4 } from "@/lib/can-play";

export type Stage = "queued" | "analyzing" | "planning" | "rendering" | "ready" | "failed";

/* A refine never replaces a clip. It adds a version. Nothing a customer
   liked is destroyed by asking for a change, and they can switch back. */
export type VariationVersion = {
  n: number;
  title: string;
  logline: string;
  src: string;
  poster: string;
  duration: string;
  /** What was asked for. null on the original. */
  instruction: string | null;
  /** Links that save the file. Hi res is null when the plan does not
      include it, because the pipeline never makes that link for Free. */
  downloadHd?: string | null;
  downloadPreview?: string | null;
  /** The word across the middle is part of the video file. False for the
      clean copy, and for cuts made before the file carried it. */
  marked?: boolean;
};

export type Variation = {
  id: string;
  label: string;
  strategy: string;
  blurb: string;
  src: string;
  poster: string;
  duration: string;
  status: "pending" | "rendering" | "ready" | "refining";
  downloaded: boolean;
  downloadHd?: string | null;
  downloadPreview?: string | null;
  marked?: boolean;
  versions: VariationVersion[];
  /** Index into versions. */
  active: number;
  refinesUsed: number;
  refineError?: string | null;
};

// The re-cut actions and their limit live in lib/refine, so a screen that
// only draws them does not need this file. Still exported from here for the
// code that already reads them from the dashboard's state.
export { MAX_REFINES, REFINE_INTENTS };

export type Job = {
  id: string;
  fileName: string;
  sourceUrl: string | null; // objectURL, lost on reload by design
  sourcePoster: string;
  duration: string;
  category: string;
  /** What the brief decided the ad is selling. null until understanding lands. */
  product: string | null;
  stage: Stage;
  substatus: string;
  /** One sentence about this set of cuts, such as why there are two. */
  note: string;
  createdAt: number;
  variations: Variation[];
};

export type JobOptions = {
  /** Burn our own captions. Paid plans only; off by default because most
      source ads already carry their own and stacking looks broken. */
  captions?: boolean;
};

type State = {
  userName: string;
  email: string;
  plan: PlanId;
  tokens: number;
  jobs: Job[];
  previewPlayed: boolean;
  anyDownloaded: boolean;
};

type Ctx = State & {
  hd: boolean;
  /** True when talking to a real pipeline rather than simulating one. */
  live: boolean;
  /** True when nobody is signed in and the balance and plan are pretend. */
  demo: boolean;
  /** True until the library has arrived from the server for the first time. */
  syncing: boolean;
  /** Ask the server again for the plan and the balance. Resolves to the plan. */
  refreshAccount: () => Promise<PlanId | null>;
  billing: Billing;
  startJob: (
    file: File,
    /** `seconds` is 0 when this browser could not measure the video. */
    meta: { duration: string; seconds: number },
    opts?: JobOptions
  ) => "ok" | "no-tokens";
  download: (jobId: string, variationId: string, kind: "hd" | "preview") => void;
  /** Re-cut one variation. Paid plans only; free opens the upgrade modal. */
  refine: (jobId: string, variationId: string, intent: string, note: string) => void;
  /** Switch which version of a variation is live. */
  setVersion: (jobId: string, variationId: string, n: number) => void;
  /** A link to the live version of a cut in a format every browser plays.
      The first time, the pipeline makes the file, which takes seconds. Left
      out when there is no pipeline to ask. */
  openCopy?: (jobId: string, variationId: string) => Promise<string>;
  markPreviewPlayed: () => void;
  setPlan: (p: PlanId) => void;
  resetDemo: () => void;
  upgradeOpen: boolean;
  openUpgrade: () => void;
  closeUpgrade: () => void;
  /** The plans, full screen. Every way to more tokens or a bigger plan
      opens this, from wherever the customer happens to be. */
  plansOpen: boolean;
  openPlans: () => void;
  closePlans: () => void;
  /** The name on screen, after the account page has saved a new one. */
  setUserName: (name: string) => void;
};

const DashboardContext = createContext<Ctx | null>(null);
export const useDashboard = () => {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error("useDashboard outside provider");
  return ctx;
};

/* Inlined at build time by Next.js. Empty string means simulate. */
const PIPELINE_URL = (process.env.NEXT_PUBLIC_PIPELINE_URL ?? "").replace(/\/$/, "");
const LIVE = PIPELINE_URL.length > 0;

const STORAGE_KEY = LIVE ? "admultiply-live-v1" : "admultiply-demo-v2";
const POLL_MS = 2000;

const INITIAL_STATE: State = {
  userName: "Alex",
  email: "alex@company.com",
  plan: "free",
  tokens: getPlan("free").tokens,
  jobs: [],
  previewPlayed: false,
  anyDownloaded: false,
};

/* ------------------------------------------------------------------------ */
/* Live mode: the API contract (mirrors spike/api.py)                       */
/* ------------------------------------------------------------------------ */

type ApiVersion = {
  n: number;
  title: string;
  logline: string;
  url: string;
  poster: string;
  duration_s: number;
  instruction: string | null;
  download_hd?: string | null;
  download_preview?: string | null;
  marked?: boolean;
};

type ApiVariation = {
  id: string;
  strategy: string;
  title: string;
  logline: string;
  url: string;
  poster: string;
  duration_s: number;
  status: "ready" | "refining";
  versions: ApiVersion[];
  active: number;
  refines_used: number;
  refine_error?: string | null;
  download_hd?: string | null;
  download_preview?: string | null;
  marked?: boolean;
};

type ApiJob = {
  id: string;
  stage: string;
  detail: string;
  file_name: string;
  error: string | null;
  category: string | null;
  product: string | null;
  planned: { strategy: string; title: string; logline: string }[];
  /** A slot is null until its cut has rendered; they finish in any order. */
  variations: (ApiVariation | null)[];
  warnings: string[];
  note?: string | null;
  created_at?: string | null;
  /** Length of the uploaded video, in seconds. */
  source_s?: number | null;
  /** Balance after this upload. Only on the answer to the upload itself. */
  tokens?: number | null;
};

/* The pipeline reports finer stages than the stepper shows. */
const STAGE_MAP: Record<string, Stage> = {
  queued: "queued",
  probing: "analyzing",
  analyzing: "analyzing",
  transcribing: "analyzing",
  understanding: "planning",
  planning: "planning",
  rendering: "rendering",
  ready: "ready",
  failed: "failed",
};

const CATEGORY_LABEL: Record<string, string> = {
  "talking-head": "Talking head",
  tutorial: "Tutorial",
  lifestyle: "Lifestyle",
  montage: "Montage",
  testimonial: "Testimonial",
  mixed: "Mixed",
};

const fmtDuration = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/* The pipeline answers with complete signed links in production and with
   bare paths on a laptop. */
const absolute = (url: string | null | undefined) =>
  !url ? "" : /^https?:\/\//.test(url) ? url : PIPELINE_URL + url;

/* A signed link to the same file is a different string each time it is made.
   Keep the one already in use, or the player is handed a new address every
   time a job is polled and starts loading the video again from the start. */
const steady = (prev: string | undefined, next: string) =>
  prev && next && prev.split("?")[0] === next.split("?")[0] ? prev : next;

/* Who is asking. Every request to the pipeline carries the session's access
   token, and the pipeline checks it with Supabase before it does anything.
   getSession renews an expired token by itself for as long as the session
   lasts. Once the session is over there is nothing to renew, and a dashboard
   left open would only fail at whatever it was asked next, so it goes to the
   login instead and comes back to the same page afterwards. */
let authClient: ReturnType<typeof supabaseBrowser> | undefined;

async function pipeline(path: string, init: RequestInit = {}): Promise<Response> {
  if (authClient === undefined) authClient = supabaseBrowser();
  const headers = new Headers(init.headers);
  if (authClient) {
    const { data, error } = await authClient.auth.getSession();
    const token = data.session?.access_token;
    if (!token) {
      // No connection is not the end of a session. Let the caller say so.
      if (error && isAuthRetryableFetchError(error)) throw error;
      const back = encodeURIComponent(window.location.pathname);
      // A full page load on purpose: it drops every page kept in this tab, so
      // whoever signs in next starts from nothing.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/login?next=${back}&ended=1`);
      // The page is on its way out. Never settling keeps an error from
      // flashing up on it first.
      return new Promise<Response>(() => {});
    }
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(`${PIPELINE_URL}${path}`, { ...init, headers });
}

const emptyVersions = (): Pick<Variation, "versions" | "active" | "refinesUsed"> => ({
  versions: [],
  active: 0,
  refinesUsed: 0,
});

/* Reviving persisted state.

   Anything in localStorage may have been written by an older build of the app
 , which is the normal thing to happen to anyone who used the dashboard
   before a deploy. Fields added since are simply absent from it, and the old
   `JSON.parse(raw) as State` cast asserted they were there, so the gap stayed
   invisible until something dereferenced one. `versions` arriving with the
   refine feature crashed the results tabs on `v.versions.length` for exactly
   this reason.

   Spreading over a defaults object fixes the whole class of problem rather
   than that one field: JSON has no `undefined`, so an absent key cannot
   override its default, and every field added from here on is covered as long
   as it gets a default below. */

const VARIATION_DEFAULTS: Omit<Variation, "id"> = {
  label: "",
  strategy: "",
  blurb: "",
  src: "",
  poster: "",
  duration: "",
  status: "ready",
  downloaded: false,
  versions: [],
  active: 0,
  refinesUsed: 0,
  refineError: null,
};

const JOB_DEFAULTS: Omit<Job, "id"> = {
  fileName: "",
  sourceUrl: null,
  sourcePoster: "",
  duration: "",
  category: "",
  product: null,
  stage: "ready",
  substatus: "",
  note: "",
  createdAt: 0,
  variations: [],
};

function reviveVariation(raw: unknown): Variation {
  const v = { ...VARIATION_DEFAULTS, ...(raw as Partial<Variation>) } as Variation;
  const versions = Array.isArray(v.versions) ? v.versions : [];
  return {
    ...v,
    versions,
    // A stored index can outlive the list it pointed into.
    active: Math.min(Math.max(v.active ?? 0, 0), Math.max(versions.length - 1, 0)),
  };
}

function reviveJob(raw: unknown): Job {
  const j = { ...JOB_DEFAULTS, ...(raw as Partial<Job>) } as Job;
  return {
    ...j,
    variations: Array.isArray(j.variations) ? j.variations.map(reviveVariation) : [],
  };
}

function placeholderVariations(jobId: string, count: number): Variation[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${jobId}_v${i}`,
    label: `Variation ${i + 1}`,
    strategy: `Variation ${i + 1}`,
    blurb: "",
    src: "",
    poster: "",
    duration: "",
    status: "pending",
    downloaded: false,
    ...emptyVersions(),
  }));
}

/** Merge an API snapshot into the Job the screens hold. */
function fromApi(job: Job, api: ApiJob, downloaded?: ReadonlySet<string>): Job {
  const stage = STAGE_MAP[api.stage] ?? job.stage;
  // Slots the pipeline has not filled yet arrive as null, because the cuts
  // render in parallel and each one is placed at its own index rather than
  // appended. A null simply means that slot is still rendering.
  const done = api.variations ?? [];
  const planned = api.planned ?? [];
  // Two cuts when a third would repeat them, or when the ad is short. Until
  // that is decided the length of the ad says how many to hold a place for.
  const slots = Math.max(planned.length, done.length) || cutsFor(api.source_s);

  const variations: Variation[] = Array.from({ length: slots }, (_, i) => {
    const prev = job.variations[i];
    const d = done[i];
    if (d) {
      return {
        id: d.id,
        label: d.title,
        strategy: d.strategy,
        blurb: d.logline,
        src: steady(prev?.src, absolute(d.url)),
        poster: steady(prev?.poster, absolute(d.poster)),
        duration: fmtDuration(d.duration_s),
        status: d.status === "refining" ? "refining" : "ready",
        downloaded: prev?.downloaded || (downloaded?.has(d.id) ?? false),
        downloadHd: d.download_hd ? absolute(d.download_hd) : null,
        downloadPreview: d.download_preview ? absolute(d.download_preview) : null,
        marked: Boolean(d.marked),
        versions: (d.versions ?? []).map((v) => {
          const was = prev?.versions.find((x) => x.n === v.n);
          return {
            n: v.n,
            title: v.title,
            logline: v.logline,
            src: steady(was?.src, absolute(v.url)),
            poster: steady(was?.poster, absolute(v.poster)),
            duration: fmtDuration(v.duration_s),
            instruction: v.instruction,
            downloadHd: v.download_hd ? absolute(v.download_hd) : null,
            downloadPreview: v.download_preview ? absolute(v.download_preview) : null,
            marked: Boolean(v.marked),
          };
        }),
        active: d.active ?? 0,
        refinesUsed: d.refines_used ?? 0,
        refineError: d.refine_error ?? null,
      };
    }
    const p = planned[i];
    return {
      id: prev?.id ?? `${job.id}_v${i}`,
      label: p?.title ?? prev?.label ?? `Variation ${i + 1}`,
      strategy: p?.strategy ?? prev?.strategy ?? `Variation ${i + 1}`,
      blurb: p?.logline ?? prev?.blurb ?? "",
      src: "",
      poster: "",
      duration: "",
      status: stage === "rendering" ? "rendering" : "pending",
      downloaded: false,
      ...emptyVersions(),
    };
  });

  return {
    ...job,
    stage,
    substatus: api.error ?? api.detail ?? "",
    category: api.category ? (CATEGORY_LABEL[api.category] ?? api.category) : job.category,
    product: api.product ?? job.product,
    duration: api.source_s ? fmtDuration(api.source_s) : job.duration,
    note: api.note ?? "",
    variations,
  };
}

/** A job the server knows about and this browser has not seen yet. */
function adopt(api: ApiJob, downloaded?: ReadonlySet<string>): Job {
  const made = api.created_at ? Date.parse(api.created_at) : NaN;
  const blank: Job = {
    id: api.id,
    fileName: api.file_name,
    sourceUrl: null,
    sourcePoster: "",
    duration: "",
    category: "",
    product: null,
    stage: "queued",
    substatus: "",
    note: "",
    createdAt: Number.isNaN(made) ? Date.now() : made,
    variations: [],
  };
  return fromApi(blank, api, downloaded);
}

/* What to tell a customer when the pipeline says no.

   FastAPI errors are JSON, `{"detail": "..."}`, so the raw body is not
   something to put in a toast; the detail is, when it is a sentence. A
   validation error's detail is a list of objects, which falls back.

   A network failure is told apart by type, not wording: fetch rejects with a
   TypeError in every browser, but the message is "Failed to fetch" in Chrome
   and "Load failed" in Safari, and the client reviews this on an iPhone. */
const UNREACHABLE = "We couldn't reach AdMultiply. Check your connection and try again.";

async function refusal(res: Response, fallback: string): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body?.detail === "string" && body.detail.trim()) return body.detail;
  } catch {}
  return fallback;
}

const forCustomer = (e: unknown, fallback: string) =>
  e instanceof TypeError ? UNREACHABLE : e instanceof Error && e.message ? e.message : fallback;

/* ------------------------------------------------------------------------ */
/* Demo mode: simulated pipeline                                             */
/* ------------------------------------------------------------------------ */

const STOCK = [
  {
    strategy: "The hook",
    blurb: "Opens on your strongest moment to stop the scroll in the first second.",
    src: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
    poster: "https://images.unsplash.com/photo-1488161628813-04466f872be2?auto=format&fit=crop&w=300&h=540&q=80",
    duration: "0:15",
  },
  {
    strategy: "The problem",
    blurb: "Frames the pain point, then lands your product as the answer.",
    src: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4",
    poster: "https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&w=300&h=540&q=80",
    duration: "0:15",
  },
  {
    strategy: "The proof",
    blurb: "Leads with credibility and outcomes to convert warm audiences.",
    src: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4",
    poster: "https://images.unsplash.com/photo-1483985988355-763728e1935b?auto=format&fit=crop&w=300&h=540&q=80",
    duration: "0:15",
  },
];

const CATEGORIES = ["E-commerce", "Fitness", "SaaS", "Beauty", "Food & Drink"];

const DEMO_PRODUCT: Record<string, string> = {
  "E-commerce": "a direct-to-consumer homeware range",
  Fitness: "a strength-training app subscription",
  SaaS: "a team scheduling tool",
  Beauty: "a daily cleanser",
  "Food & Drink": "a recipe meal-kit box",
};

const ANALYZE_LINES = [
  "Indexing scenes…",
  "Found 6 key scenes",
  "Transcribing audio…",
  "Transcript complete, 214 words",
];
const PLAN_LINES = [
  "Studying your winning formula…",
  "The hook drafted",
  "The problem drafted",
  "The proof drafted",
];

/* ------------------------------------------------------------------------ */

/* What the server already knows about whoever is signed in.
   Null means no account, which is the demo path. */
export type Account = {
  id: string;
  email: string;
  name: string;
  plan: string;
  tokens: number;
  subscribed?: boolean;
  periodEnd?: string | null;
  endsAtPeriodEnd?: boolean;
  tokensRefillAt?: string | null;
};

/* What Stripe has told us about this account's subscription. */
export type Billing = {
  /** There is a Stripe subscription behind the plan. */
  subscribed: boolean;
  /** When the period that has been paid for ends, as an ISO date. */
  periodEnd: string | null;
  /** It stops at periodEnd instead of renewing. */
  endsAtPeriodEnd: boolean;
  /** When the monthly tokens refill for an account with no subscription,
      as an ISO date. Null for subscribers, whose date is periodEnd. */
  tokensRefillAt: string | null;
};

const billingOf = (a: Account | null | undefined): Billing => ({
  subscribed: Boolean(a?.subscribed),
  periodEnd: a?.periodEnd ?? null,
  endsAtPeriodEnd: Boolean(a?.endsAtPeriodEnd),
  tokensRefillAt: a?.tokensRefillAt ?? null,
});

export function DashboardProvider({
  children,
  account = null,
}: {
  children: ReactNode;
  account?: Account | null;
}) {
  const toast = useToast();
  const [hydrated, setHydrated] = useState(false);
  const [state, setState] = useState<State>(() =>
    account
      ? {
          ...INITIAL_STATE,
          userName: account.name,
          email: account.email,
          plan: account.plan as PlanId,
          tokens: account.tokens,
        }
      : INITIAL_STATE
  );
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const openPlans = useCallback(() => setPlansOpen(true), []);
  const closePlans = useCallback(() => setPlansOpen(false), []);
  const setUserName = useCallback(
    (name: string) => setState((s) => ({ ...s, userName: name })),
    []
  );
  const [billing, setBilling] = useState<Billing>(() => billingOf(account));
  const hasAccount = Boolean(account);
  /* With an account and a pipeline, the library is the server's. */
  const serverOwned = LIVE && hasAccount;
  const [syncing, setSyncing] = useState(serverOwned);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const pollers = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());
  /* Which cuts this browser has saved. The one thing about a job that is
     true of the device rather than of the account, so it stays here. */
  const downloadedIds = useRef<Set<string>>(new Set());

  // hydrate from localStorage
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<State>;
        const revived = Array.isArray(parsed.jobs) ? parsed.jobs.map(reviveJob) : [];
        revived.forEach((j) =>
          j.variations.forEach((v) => v.downloaded && downloadedIds.current.add(v.id))
        );
        const saved: State = {
          ...INITIAL_STATE,
          ...parsed,
          // A library kept in the browser belonged to one device and could
          // be edited there. With an account it is loaded from the server
          // below, so anything stored here is left behind.
          jobs: serverOwned ? [] : revived,
          // The server is the authority on who this is and what they have.
          // Letting a stale local copy win here is how someone ends up looking
          // at another account's name, or at a balance they already spent.
          ...(account
            ? {
                userName: account.name,
                email: account.email,
                plan: account.plan as PlanId,
                tokens: account.tokens,
              }
            : {}),
        };
        saved.jobs = saved.jobs.map((j) => ({
          ...j,
          sourceUrl: null, // objectURLs don't survive reloads
          // In demo mode a reload finishes any mid-flight job; in live mode
          // we resume polling instead, below.
          stage: LIVE || j.stage === "ready" || j.stage === "failed" ? j.stage : "ready",
          substatus: LIVE ? j.substatus : "",
          variations: LIVE
            ? j.variations
            : j.variations.map((v) => ({ ...v, status: "ready" })),
        }));
        // The server cannot read localStorage, so the first draw has to be
        // without it, and this second one is the point and not an accident.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setState(saved);
      }
    } catch {}
    setHydrated(true);
  }, [account, serverOwned]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }, [state, hydrated]);

  useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
      pollers.current.forEach(clearInterval);
    },
    []
  );

  const later = (ms: number, fn: () => void) => {
    timers.current.push(setTimeout(fn, ms));
  };

  const patchJob = useCallback((id: string, patch: Partial<Job> | ((j: Job) => Partial<Job>)) => {
    setState((s) => ({
      ...s,
      jobs: s.jobs.map((j) =>
        j.id === id ? { ...j, ...(typeof patch === "function" ? patch(j) : patch) } : j
      ),
    }));
  }, []);

  /* ---------------------------------------------------------------- live */

  /* Jobs whose completion toast has already fired. */
  const announced = useRef<Set<string>>(new Set());

  const stopPolling = useCallback((jobId: string) => {
    const t = pollers.current.get(jobId);
    if (t) clearInterval(t);
    pollers.current.delete(jobId);
  }, []);

  const patchVariation = useCallback(
    (
      jobId: string,
      variationId: string,
      patch: Partial<Variation> | ((v: Variation) => Partial<Variation>)
    ) => {
      setState((s) => ({
        ...s,
        jobs: s.jobs.map((j) =>
          j.id !== jobId
            ? j
            : {
                ...j,
                variations: j.variations.map((v) =>
                  v.id === variationId
                    ? { ...v, ...(typeof patch === "function" ? patch(v) : patch) }
                    : v
                ),
              }
        ),
      }));
    },
    []
  );

  /* Ask the server what this account has. It is the authority on both the
     plan and the balance: a job that failed gave its token back there, and
     a payment changed the plan there, and neither told this browser. */
  const refreshAccount = useCallback(async (): Promise<PlanId | null> => {
    if (!hasAccount) return null;
    try {
      const res = await fetch("/api/account", { cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) return null;
      const plan = body.account.plan as PlanId;
      setState((s) => ({ ...s, plan, tokens: body.account.tokens as number }));
      setBilling(billingOf(body.account as Account));
      return plan;
    } catch {
      return null;
    }
  }, [hasAccount]);

  /* A token that was reserved for a job that did not happen. The server has
     already returned it; this brings the number on screen back in line. */
  const tokenReturned = useCallback(() => {
    if (hasAccount) void refreshAccount();
    else setState((s) => ({ ...s, tokens: s.tokens + 1 }));
  }, [hasAccount, refreshAccount]);

  const poll = useCallback(
    (jobId: string) => {
      if (pollers.current.has(jobId)) return;
      const tick = async () => {
        try {
          const res = await pipeline(`/jobs/${jobId}`);
          if (res.status === 404) {
            stopPolling(jobId);
            patchJob(jobId, { stage: "failed", substatus: "This job is no longer on the server." });
            return;
          }
          if (!res.ok) return;
          const api = (await res.json()) as ApiJob;
          setState((s) => ({
            ...s,
            jobs: s.jobs.map((j) => (j.id === jobId ? fromApi(j, api) : j)),
          }));
          if (api.stage === "ready") {
            // A refine runs on a job that is already "ready", so stage alone
            // isn't enough to stop polling, and the completion toast must
            // only fire once, not again after every re-cut.
            if (!announced.current.has(jobId)) {
              announced.current.add(jobId);
              toast(`Your ${(api.variations ?? []).length} variations are ready 🎉`);
              if (api.warnings?.length) console.info("[pipeline]", api.warnings);
            }
            if (!(api.variations ?? []).some((v) => v?.status === "refining")) {
              stopPolling(jobId);
            }
          } else if (api.stage === "failed") {
            stopPolling(jobId);
            tokenReturned();
            toast(api.error ?? "Processing failed", "error");
          }
        } catch {
          /* network blip, try again next tick */
        }
      };
      tick();
      pollers.current.set(jobId, setInterval(tick, POLL_MS));
    },
    [patchJob, stopPolling, toast, tokenReturned]
  );

  // Resume polling any job that was mid-flight when the page loaded.
  useEffect(() => {
    if (!hydrated || !LIVE || serverOwned) return;
    state.jobs
      .filter((j) => j.stage !== "ready" && j.stage !== "failed")
      .forEach((j) => poll(j.id));
    // Only on hydrate; later jobs start their own polling in startJob.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  /* The library, from the server. Run when the dashboard opens and again
     whenever the plan changes, because the links in it are made for the plan:
     the moment a Free account becomes a paid one, the same request returns
     hi res links to everything it already made.

     A job this browser started in the last few seconds may not be in the
     answer yet. Those are kept rather than dropped, so an upload cannot
     vanish from the screen because the list arrived a moment before it. */
  const loadLibrary = useCallback(async () => {
    try {
      const res = await pipeline("/jobs");
      if (!res.ok) return;
      const list = (await res.json()) as ApiJob[];
      setState((s) => {
        const known = new Map(s.jobs.map((j) => [j.id, j]));
        const listed = new Set(list.map((a) => a.id));
        const fromServer = list.map((a) => {
          const mine = known.get(a.id);
          return mine ? fromApi(mine, a, downloadedIds.current) : adopt(a, downloadedIds.current);
        });
        const justStarted = s.jobs.filter(
          (j) => !listed.has(j.id) && j.stage !== "ready" && j.stage !== "failed"
        );
        return { ...s, jobs: [...justStarted, ...fromServer] };
      });
      list
        .filter(
          (a) =>
            (a.stage !== "ready" && a.stage !== "failed") ||
            (a.variations ?? []).some((v) => v?.status === "refining")
        )
        .forEach((a) => {
          // Already known to be finished, so its toast has been and gone.
          if (a.stage === "ready") announced.current.add(a.id);
          poll(a.id);
        });
    } catch {
      /* offline, or the pipeline is restarting: the next visit tries again */
    } finally {
      setSyncing(false);
    }
  }, [poll]);

  useEffect(() => {
    if (!hydrated || !serverOwned) return;
    void loadLibrary();
  }, [hydrated, serverOwned, state.plan, loadLibrary]);

  const startLive = useCallback(
    (job: Job, file: File, opts: JobOptions) => {
      const body = new FormData();
      body.append("file", file, file.name);
      body.append("id", job.id);
      // Asking for captions is all this says. Whether the plan includes
      // them, and whether the result carries a watermark, is the pipeline's
      // decision, read from the account and not from anything sent here.
      body.append("captions", String(Boolean(opts.captions)));

      playsMp4()
        .then((yes) => {
          // Told now, the pipeline has the other format waiting when each
          // cut is done, and this browser shows them as fast as any other.
          if (!yes) body.append("open_copy", "true");
          return pipeline("/jobs", { method: "POST", body });
        })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(
              await refusal(res, "That upload didn't go through. Please try again.")
            );
          }
          // The pipeline took the token and says what is left.
          const api = (await res.json().catch(() => null)) as ApiJob | null;
          if (typeof api?.tokens === "number") {
            const left = api.tokens;
            setState((s) => ({ ...s, tokens: left }));
          }
          poll(job.id);
        })
        .catch((e: unknown) => {
          const message = forCustomer(e, "That upload didn't go through. Please try again.");
          patchJob(job.id, { stage: "failed", substatus: message });
          tokenReturned();
          toast(message, "error");
        });
    },
    [poll, patchJob, toast, tokenReturned]
  );

  /* ---------------------------------------------------------------- demo */

  const startDemo = useCallback(
    (id: string, category: string) => {
      let t = 1400;
      later(t, () => patchJob(id, { stage: "analyzing", substatus: ANALYZE_LINES[0] }));
      ANALYZE_LINES.slice(1).forEach((line) => {
        t += 1400;
        later(t, () => patchJob(id, { substatus: line }));
      });
      t += 1400;
      later(t, () =>
        patchJob(id, {
          stage: "planning",
          substatus: PLAN_LINES[0],
          // Understanding lands with planning, same as the live pipeline.
          product: DEMO_PRODUCT[category] ?? "the product in your ad",
        })
      );
      PLAN_LINES.slice(1).forEach((line) => {
        t += 1100;
        later(t, () => patchJob(id, { substatus: line }));
      });
      for (let i = 0; i < 3; i++) {
        t += i === 0 ? 1100 : 2400;
        const idx = i;
        later(t, () =>
          patchJob(id, (j) => ({
            stage: "rendering",
            substatus: `Rendering variation ${idx + 1} of 3…`,
            variations: j.variations.map((v, vi) =>
              vi === idx ? { ...v, status: "rendering" } : v
            ),
          }))
        );
        later(t + 2200, () =>
          patchJob(id, (j) => ({
            variations: j.variations.map((v, vi) =>
              vi === idx ? { ...v, status: "ready" } : v
            ),
          }))
        );
      }
      t += 2600;
      later(t, () => {
        patchJob(id, { stage: "ready", substatus: "" });
        toast(`Your ${STOCK.length} variations are ready 🎉`);
      });
    },
    [patchJob, toast]
  );

  /* ---------------------------------------------------------------- api */

  const startJob = useCallback(
    (file: File, meta: { duration: string; seconds: number }, opts: JobOptions = {}): "ok" | "no-tokens" => {
      // A courtesy, so nobody uploads a whole video to be told no. The
      // pipeline checks the real balance and is the one that takes the token.
      if (state.tokens <= 0) return "no-tokens";

      const id = `job_${Date.now().toString(36)}`;
      const job: Job = {
        id,
        fileName: file.name,
        sourceUrl: URL.createObjectURL(file),
        sourcePoster: "",
        duration: meta.duration,
        category: LIVE ? "Analysing…" : CATEGORIES[state.jobs.length % CATEGORIES.length],
        product: null,
        stage: "queued",
        substatus: "Waiting for a worker…",
        note: "",
        createdAt: Date.now(),
        variations: LIVE
          ? placeholderVariations(id, cutsFor(meta.seconds))
          : STOCK.map((s, i) => ({
              id: `${id}_v${i}`,
              label: `Hook ${String.fromCharCode(65 + i)}`,
              strategy: s.strategy,
              blurb: s.blurb,
              src: s.src,
              poster: s.poster,
              duration: s.duration,
              status: "pending" as const,
              downloaded: false,
              versions: [
                {
                  n: 1,
                  title: `Hook ${String.fromCharCode(65 + i)}`,
                  logline: s.blurb,
                  src: s.src,
                  poster: s.poster,
                  duration: s.duration,
                  instruction: null,
                },
              ],
              active: 0,
              refinesUsed: 0,
            })),
      };

      // Shown as spent at once; the pipeline's answer then sets the real
      // figure, and a failure sets it back.
      setState((s) => ({ ...s, tokens: s.tokens - 1, jobs: [job, ...s.jobs] }));

      if (LIVE) startLive(job, file, opts);
      else startDemo(id, job.category);
      return "ok";
    },
    [state.tokens, state.jobs.length, startLive, startDemo]
  );

  const download = useCallback(
    (jobId: string, variationId: string, kind: "hd" | "preview") => {
      const plan = getPlan(state.plan);
      if (kind === "hd" && !plan.hd) {
        setUpgradeOpen(true);
        return;
      }
      // The flywheel vote, in production this hits the events table + PostHog.
      console.info("[event] variation_downloaded", { jobId, variationId, kind, plan: state.plan });

      const v = state.jobs.find((j) => j.id === jobId)?.variations.find((x) => x.id === variationId);
      if (LIVE) {
        // Which file this is was settled by the pipeline when it made the
        // links: a Free account has no hi res link to follow.
        const link = (kind === "hd" ? v?.downloadHd : v?.downloadPreview) ?? "";
        if (!link) {
          toast("Download failed, try again", "error");
          return;
        }
        if (link.includes("?")) {
          // A signed link that tells the browser to save the file under its
          // proper name, so following it downloads without leaving the page.
          const a = document.createElement("a");
          a.href = link;
          a.rel = "noopener";
          document.body.appendChild(a);
          a.click();
          a.remove();
        } else {
          // A laptop's plain file link would open in the tab, so it is
          // pulled as a blob and handed over as a same origin object URL.
          fetch(link)
            .then((r) => r.blob())
            .then((blob) => {
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `${(v?.strategy ?? "micro-ad").replace(/[^\w]+/g, "-").toLowerCase()}.mp4`;
              a.click();
              URL.revokeObjectURL(url);
            })
            .catch(() => toast("Download failed, try again", "error"));
        }
      }

      downloadedIds.current.add(variationId);
      setState((s) => ({
        ...s,
        anyDownloaded: true,
        jobs: s.jobs.map((j) =>
          j.id === jobId
            ? {
                ...j,
                variations: j.variations.map((x) =>
                  x.id === variationId ? { ...x, downloaded: true } : x
                ),
              }
            : j
        ),
      }));
      toast(kind === "hd" ? "HD download started" : "Low-res, watermarked download started");
    },
    [state.plan, state.jobs, toast]
  );

  const refine = useCallback(
    (jobId: string, variationId: string, intent: string, note: string) => {
      // Gated on the plan, exactly like HD downloads. When real auth lands
      // this reads the real plan instead of the demo one, nothing else changes.
      if (!getPlan(state.plan).hd) {
        setUpgradeOpen(true);
        return;
      }
      const job = state.jobs.find((j) => j.id === jobId);
      const index = job?.variations.findIndex((v) => v.id === variationId) ?? -1;
      const current = index >= 0 ? job!.variations[index] : undefined;
      if (!current || current.refinesUsed >= MAX_REFINES) return;

      patchVariation(jobId, variationId, { status: "refining", refineError: null });
      // The richest flywheel signal we collect: the customer saying, in words,
      // exactly what was wrong with a cut.
      console.info("[event] variation_refined", { jobId, variationId, intent, note });

      if (!LIVE) {
        later(2200, () => {
          patchVariation(jobId, variationId, (v) => {
            const n = v.versions.length + 1;
            const label = REFINE_INTENTS.find((x) => x.id === intent)?.label ?? "Revised";
            const next: VariationVersion = {
              n,
              title: `${label} · v${n}`,
              logline: note.trim() || v.blurb,
              src: v.src,
              poster: v.poster,
              duration: v.duration,
              instruction: note.trim() || intent,
            };
            return {
              status: "ready",
              versions: [...v.versions, next],
              active: v.versions.length,
              refinesUsed: v.refinesUsed + 1,
              label: next.title,
              blurb: next.logline,
            };
          });
          toast("Re-cut done");
        });
        return;
      }

      pipeline(`/jobs/${jobId}/variations/${index}/refine`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intent, note }),
      })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(
              await refusal(res, "That re-cut didn't go through. Please try again.")
            );
          }
          poll(jobId); // the job is already "ready", so polling has stopped
        })
        .catch((e: unknown) => {
          patchVariation(jobId, variationId, {
            status: "ready",
            refineError: forCustomer(e, "That re-cut didn't go through. Please try again."),
          });
          toast("Couldn't re-cut that one", "error");
        });
    },
    [state.plan, state.jobs, patchVariation, poll, toast]
  );

  const setVersion = useCallback(
    (jobId: string, variationId: string, n: number) => {
      const job = state.jobs.find((j) => j.id === jobId);
      const index = job?.variations.findIndex((v) => v.id === variationId) ?? -1;
      const current = index >= 0 ? job!.variations[index] : undefined;
      const picked = current?.versions.find((v) => v.n === n);
      if (!current || !picked) return;

      patchVariation(jobId, variationId, {
        active: current.versions.indexOf(picked),
        src: picked.src,
        poster: picked.poster,
        duration: picked.duration,
        label: picked.title,
        blurb: picked.logline,
        downloadHd: picked.downloadHd ?? null,
        downloadPreview: picked.downloadPreview ?? null,
        marked: picked.marked ?? false,
      });

      if (LIVE) {
        pipeline(`/jobs/${jobId}/variations/${index}/version/${n}`, {
          method: "POST",
        }).catch(() => {});
      }
    },
    [state.jobs, patchVariation]
  );

  const openLinks = useRef(new Map<string, Promise<string>>());
  const openCopy = useCallback(
    (jobId: string, variationId: string): Promise<string> => {
      const job = state.jobs.find((j) => j.id === jobId);
      const index = job?.variations.findIndex((v) => v.id === variationId) ?? -1;
      const v = index >= 0 ? job!.variations[index] : undefined;
      if (!v) return Promise.reject(new Error("no such cut"));
      const n = v.versions[v.active]?.n ?? 1;
      // The plan is part of the name: after an upgrade it is another file.
      const key = `${jobId}/${index}/${n}/${state.plan}`;
      const known = openLinks.current.get(key);
      if (known) return known;
      const asked = pipeline(`/jobs/${jobId}/variations/${index}/open/${n}`, { method: "POST" })
        .then(async (res) => {
          if (!res.ok) throw new Error(`open copy: ${res.status}`);
          return absolute(((await res.json()) as { url: string }).url);
        })
        .catch((e: unknown) => {
          openLinks.current.delete(key);
          throw e;
        });
      openLinks.current.set(key, asked);
      return asked;
    },
    [state.jobs, state.plan]
  );

  // Found out early, so the answer is there before the first video is.
  useEffect(() => {
    if (LIVE) void playsMp4();
  }, []);

  const markPreviewPlayed = useCallback(
    () => setState((s) => (s.previewPlayed ? s : { ...s, previewPlayed: true })),
    []
  );

  const setPlan = useCallback(
    (p: PlanId) => {
      // The demo's own control, and only the demo's. An account's plan is
      // what Stripe says was paid for: it is written by the payment webhook
      // and by nothing in this browser, so here it does nothing at all.
      if (hasAccount) return;
      setState((s) => ({ ...s, plan: p, tokens: Math.max(s.tokens, getPlan(p).tokens) }));
      toast(`Plan switched to ${getPlan(p).name}`, "info");
    },
    [toast, hasAccount]
  );

  const resetDemo = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    pollers.current.forEach(clearInterval);
    pollers.current.clear();
    setState(INITIAL_STATE);
    toast("Demo reset", "info");
  }, [toast]);

  return (
    <DashboardContext.Provider
      value={{
        ...state,
        hd: getPlan(state.plan).hd,
        live: LIVE,
        demo: !hasAccount,
        // Also true for the first moment in the browser, before the uploads
        // kept on this device have been read. A page that looks an upload up
        // by its address would otherwise say it does not exist.
        syncing: syncing || !hydrated,
        refreshAccount,
        billing,
        startJob,
        download,
        refine,
        setVersion,
        openCopy: LIVE ? openCopy : undefined,
        markPreviewPlayed,
        setPlan,
        resetDemo,
        upgradeOpen,
        openUpgrade: () => setUpgradeOpen(true),
        closeUpgrade: () => setUpgradeOpen(false),
        plansOpen,
        openPlans,
        closePlans,
        setUserName,
      }}
    >
      {children}
    </DashboardContext.Provider>
  );
}
