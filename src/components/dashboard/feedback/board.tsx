"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ChevronUp, MessageSquare, Paperclip, Search, X } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { day } from "@/lib/dates";
import {
  CATEGORIES,
  DETAILS_MAX,
  FILE_ACCEPT,
  FILE_MAX_BYTES,
  FILE_RULE,
  FILE_TYPES,
  TITLE_MAX,
  TITLE_MIN,
  categoryLabel,
  statusLabel,
  type FeedbackCategory,
  type FeedbackPost,
  type FeedbackStatus,
} from "@/lib/feedback";
import { UNREACHABLE } from "@/lib/go-to-stripe";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useDashboard } from "../dashboard-provider";

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const edge = "border-black/[0.08] dark:border-white/[0.08]";

type Sort = "top" | "new";
type Filter = "all" | FeedbackCategory;

/* A post on screen. `rank` is the vote count the list was sorted by when it
   was put in order, kept apart from the live count so that voting for a post
   does not send it jumping up the page from under the cursor. A post just
   written ranks above everything until the list is next loaded, so its
   author sees it land. */
type Shown = FeedbackPost & { rank: number };

type Loaded =
  | { state: "loading" }
  | { state: "ready" }
  | { state: "failed"; message: string };

const SORTS: { value: Sort; label: string }[] = [
  { value: "top", label: "Most voted" },
  { value: "new", label: "Newest" },
];

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  ...CATEGORIES,
];

const STATUS_TONE: Record<FeedbackStatus, BadgeTone> = {
  open: "neutral",
  planned: "info",
  in_progress: "brand",
  done: "success",
  declined: "neutral",
};

const sizeOf = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/* The words in a title that say what it is about, for spotting a post that
   asks for the same thing. Short words and the ones every request shares
   are left out. */
const COMMON = new Set([
  "that", "this", "with", "from", "have", "would", "could", "should", "when", "what",
  "your", "want", "need", "like", "make", "please", "able", "into", "more", "video",
  "videos", "admultiply", "feature", "option", "does", "doesn", "cannot", "work",
]);
const wordsOf = (text: string) =>
  new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && !COMMON.has(w))
  );

/* Product feedback: ask for a feature or report a bug, see what everyone
   else has asked for, and vote for the ones you want too.

   The votes are what make it useful to the team: five customers wanting the
   same thing add to one post, and the list is sorted by how many asked. So
   as a title is typed, posts that look like the same request are offered
   for a vote before a second copy is written. */
export function FeedbackBoard() {
  const { demo } = useDashboard();
  const toast = useToast();

  const [posts, setPosts] = useState<Shown[]>([]);
  const [loaded, setLoaded] = useState<Loaded>(demo ? { state: "ready" } : { state: "loading" });
  const [attempt, setAttempt] = useState(0);

  const [sort, setSort] = useState<Sort>("top");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    // With nobody signed in there is no server to ask. Posts made in the
    // demo live on this screen and nowhere else.
    if (demo) return;
    let gone = false;
    fetch("/api/feedback", { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json().catch(() => null);
        if (gone) return;
        if (!res.ok || !body?.ok) {
          setLoaded({
            state: "failed",
            message: body?.error ?? "We could not load the feedback. Please try again.",
          });
          return;
        }
        setPosts((body.posts as FeedbackPost[]).map((p) => ({ ...p, rank: p.votes })));
        setLoaded({ state: "ready" });
      })
      .catch(() => {
        if (!gone) setLoaded({ state: "failed", message: UNREACHABLE });
      });
    return () => {
      gone = true;
    };
  }, [demo, attempt]);

  const retry = () => {
    setLoaded({ state: "loading" });
    setAttempt((n) => n + 1);
  };

  const vote = async (post: Shown) => {
    const on = !post.voted;
    const apply = (voted: boolean, votes: number) =>
      setPosts((list) => list.map((p) => (p.id === post.id ? { ...p, voted, votes } : p)));

    // Shown at once, then set to whatever the server says the count is.
    apply(on, Math.max(0, post.votes + (on ? 1 : -1)));
    if (demo) return;
    try {
      const res = await fetch(`/api/feedback/${post.id}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ on }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        apply(post.voted, post.votes);
        toast(body?.error ?? "Your vote was not saved. Please try again.", "error");
        return;
      }
      if (typeof body.votes === "number") apply(on, body.votes);
    } catch {
      apply(post.voted, post.votes);
      toast(UNREACHABLE, "error");
    }
  };

  const added = (post: FeedbackPost) =>
    setPosts((list) => [{ ...post, rank: Number.MAX_SAFE_INTEGER }, ...list]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts
      .filter((p) => filter === "all" || p.category === filter)
      .filter((p) => !q || `${p.title} ${p.details}`.toLowerCase().includes(q))
      .sort((a, b) =>
        sort === "top" && a.rank !== b.rank
          ? b.rank - a.rank
          : b.createdAt.localeCompare(a.createdAt)
      );
  }, [posts, sort, filter, query]);

  return (
    <div className="mx-auto flex w-full max-w-[780px] flex-col gap-6">
      <header>
        <h1 className="title">Product feedback</h1>
        <p className={`mt-1.5 text-sm ${muted}`}>
          Ask for a feature or report a bug. Everyone using AdMultiply can see the posts and vote
          for the ones they want too.
        </p>
      </header>

      <Composer posts={posts} onVote={vote} onAdded={added} />

      <Card className="overflow-hidden">
        <div className={`flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5 ${edge}`}>
          <Segmented label="Sort posts" size="sm" value={sort} onChange={setSort} options={SORTS} />
          <Segmented
            label="Show category"
            size="sm"
            value={filter}
            onChange={setFilter}
            options={FILTERS}
          />
          <div className="relative w-full sm:ml-auto sm:w-56">
            <Search
              size={14}
              className={`pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 ${muted}`}
            />
            <Input
              type="search"
              aria-label="Search posts"
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-9 pl-8"
            />
          </div>
        </div>

        {loaded.state === "loading" && (
          <div className="flex flex-col gap-3 p-5" aria-label="Loading posts">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        )}

        {loaded.state === "failed" && (
          <div className="flex flex-col items-center px-5 py-12 text-center">
            <p className={`text-sm ${muted}`}>{loaded.message}</p>
            <Button variant="secondary" size="sm" className="mt-4" onClick={retry}>
              Try again
            </Button>
          </div>
        )}

        {loaded.state === "ready" && visible.length === 0 && (
          <div className="flex flex-col items-center px-5 py-14 text-center">
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-xl bg-black/[0.05] dark:bg-white/[0.07] ${muted}`}
            >
              <MessageSquare size={20} />
            </span>
            <p className={`mt-4 text-sm ${muted}`}>
              {posts.length ? "No posts match that." : "No posts yet. Yours can be the first."}
            </p>
          </div>
        )}

        {loaded.state === "ready" && visible.length > 0 && (
          <ul>
            {visible.map((p, i) => (
              <li key={p.id} className={`flex gap-4 px-4 py-4 sm:px-5 ${i > 0 ? `border-t ${edge}` : ""}`}>
                <PostBody post={p} />
                <VoteButton post={p} onVote={vote} />
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function PostBody({ post }: { post: Shown }) {
  const [open, setOpen] = useState(false);
  const text = useRef<HTMLParagraphElement>(null);
  const [long, setLong] = useState(false);

  /* Whether three lines were enough is a question for the screen, not the
     character count: the same details fit on a desktop and run over on a
     phone. So it is measured, and measured again when the width changes. */
  useEffect(() => {
    const el = text.current;
    if (!el || open) return;
    const watch = new ResizeObserver(() => setLong(el.scrollHeight > el.clientHeight + 1));
    watch.observe(el);
    return () => watch.disconnect();
  }, [open, post.details]);

  return (
    <div className="min-w-0 flex-1">
      <h3 className="text-[15px] font-semibold leading-snug [overflow-wrap:anywhere]">
        {post.title}
      </h3>
      {post.details && (
        <p
          ref={text}
          className={`mt-1 whitespace-pre-line text-sm leading-relaxed [overflow-wrap:anywhere] ${muted} ${
            open ? "" : "line-clamp-3"
          }`}
        >
          {post.details}
        </p>
      )}
      <div className={`mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs ${muted}`}>
        <Badge>{categoryLabel(post.category)}</Badge>
        {post.status !== "open" && (
          <Badge tone={STATUS_TONE[post.status]}>{statusLabel(post.status)}</Badge>
        )}
        <span>{day(post.createdAt)}</span>
        {post.mine && <span>Your post</span>}
        {post.attachment && (
          <a
            href={`/api/feedback/${post.id}/attachment`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex max-w-[14rem] items-center gap-1 underline-offset-2 hover:text-[var(--color-ink)] hover:underline dark:hover:text-white"
          >
            <Paperclip size={12} className="shrink-0" />
            <span className="truncate">{post.attachment}</span>
          </a>
        )}
        {(long || open) && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="font-medium text-[var(--color-ink)] underline underline-offset-2 dark:text-white"
          >
            {open ? "Show less" : "Show more"}
          </button>
        )}
      </div>
    </div>
  );
}

function VoteButton({
  post,
  onVote,
  small = false,
}: {
  post: Shown;
  onVote: (post: Shown) => void;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={() => onVote(post)}
      aria-pressed={post.voted}
      aria-label={`${post.votes} ${post.votes === 1 ? "vote" : "votes"}. ${
        post.voted ? "Take your vote back" : "Vote for this"
      }`}
      className={`flex shrink-0 flex-col items-center justify-center self-start rounded-lg border font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500 ${
        small ? "h-10 w-10 text-xs" : "h-[52px] w-12 text-sm"
      } ${
        post.voted
          ? "border-[var(--color-ink)] bg-[var(--color-ink)] text-white dark:border-white dark:bg-white dark:text-zinc-900"
          : "border-black/15 hover:border-black/40 hover:bg-black/[0.03] dark:border-white/15 dark:hover:border-white/40 dark:hover:bg-white/[0.06]"
      }`}
    >
      <ChevronUp size={small ? 14 : 16} strokeWidth={2.2} />
      {post.votes}
    </button>
  );
}

/* The form at the top: a title, the details, Feature or Bug fix, and one
   file if it helps. */
function Composer({
  posts,
  onVote,
  onAdded,
}: {
  posts: Shown[];
  onVote: (post: Shown) => void;
  onAdded: (post: FeedbackPost) => void;
}) {
  const { demo } = useDashboard();
  const toast = useToast();
  const picker = useRef<HTMLInputElement>(null);

  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [category, setCategory] = useState<FeedbackCategory>("feature");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const started = Boolean(title || details || file);

  /* Posts that look like the same request: they share two of the words that
     matter, or one contains the other. Looked for once there is enough of a
     title to go on. */
  const similar = useMemo(() => {
    const typed = title.trim().toLowerCase();
    if (typed.length < 6) return [];
    const want = wordsOf(typed);
    return posts
      .map((p) => {
        const have = wordsOf(p.title);
        let shared = 0;
        want.forEach((w) => have.has(w) && shared++);
        const inside = p.title.toLowerCase().includes(typed);
        return { post: p, score: inside ? 10 : shared };
      })
      .filter((x) => x.score >= 2)
      .sort((a, b) => b.score - a.score || b.post.votes - a.post.votes)
      .slice(0, 3)
      .map((x) => x.post);
  }, [title, posts]);

  const clear = () => {
    setTitle("");
    setDetails("");
    setCategory("feature");
    setFile(null);
    setError("");
  };

  const choose = (picked: File | undefined) => {
    if (!picked) return;
    if (!FILE_TYPES[picked.type] || picked.size > FILE_MAX_BYTES) {
      toast(`That file cannot be attached. Use ${FILE_RULE}.`, "error");
      return;
    }
    setFile(picked);
  };

  /* The file goes from the browser straight to storage, with a one time
     link the server makes for it. Returns where it was put. */
  const upload = async (picked: File): Promise<{ path: string; name: string }> => {
    const res = await fetch("/api/feedback/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: picked.name, type: picked.type, size: picked.size }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) {
      throw new Error(body?.error ?? "That file could not be attached. Please try again.");
    }
    const supabase = supabaseBrowser();
    if (!supabase) throw new Error("That file could not be attached. Please try again.");
    const sent = await supabase.storage
      .from("feedback")
      .uploadToSignedUrl(body.path as string, body.token as string, picked, {
        contentType: picked.type,
      });
    if (sent.error) throw new Error("That file did not upload. Please try again.");
    return { path: body.path as string, name: picked.name };
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = title.trim();
    if (clean.length < TITLE_MIN) {
      setError("Give your post a short title.");
      return;
    }
    setError("");

    if (demo) {
      onAdded({
        id: `demo-${Date.now().toString(36)}`,
        title: clean,
        details: details.trim(),
        category,
        status: "open",
        votes: 1,
        createdAt: new Date().toISOString(),
        mine: true,
        voted: true,
        attachment: file?.name ?? null,
      });
      clear();
      toast("Posted. Thank you.");
      return;
    }

    setBusy(true);
    try {
      const attachment = file ? await upload(file) : null;
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: clean, details, category, attachment }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.ok) {
        toast(body?.error ?? "Your post was not saved. Please try again.", "error");
        return;
      }
      onAdded(body.post as FeedbackPost);
      clear();
      toast("Posted. Thank you.");
    } catch (err) {
      toast(err instanceof TypeError ? UNREACHABLE : err instanceof Error ? err.message : UNREACHABLE, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="overflow-hidden">
      <form onSubmit={submit} noValidate>
        <div className="flex flex-col gap-4 p-5 sm:p-6">
          <Field label="Title" htmlFor="feedback-title" error={error || undefined}>
            <Input
              id="feedback-title"
              value={title}
              maxLength={TITLE_MAX}
              placeholder="Short, descriptive title"
              invalid={Boolean(error)}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>

          {similar.length > 0 && (
            <div className="rounded-lg bg-black/[0.04] p-3 dark:bg-white/[0.05]">
              <p className="text-[13px] font-medium">Already on the list?</p>
              <p className={`mt-0.5 text-xs ${muted}`}>
                A vote on a post that asks for the same thing counts for more than a second post.
              </p>
              <ul className="mt-2.5 flex flex-col gap-2">
                {similar.map((p) => (
                  <li key={p.id} className="flex items-center gap-3">
                    <VoteButton post={p} onVote={onVote} small />
                    <span className="min-w-0 flex-1 text-[13px] font-medium leading-snug [overflow-wrap:anywhere]">
                      {p.title}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Field label="Details" htmlFor="feedback-details">
            <Textarea
              id="feedback-details"
              value={details}
              maxLength={DETAILS_MAX}
              placeholder="Describe the feature or the bug"
              onChange={(e) => setDetails(e.target.value)}
            />
          </Field>

          <div className="flex flex-col gap-1.5">
            <p id="feedback-category" className="text-[13px] font-medium">
              Category
            </p>
            <Segmented
              label="Category"
              value={category}
              onChange={setCategory}
              options={CATEGORIES}
              className="self-start"
            />
          </div>
        </div>

        <div
          className={`flex flex-wrap items-center justify-between gap-3 border-t bg-black/[0.02] px-5 py-3 dark:bg-white/[0.02] sm:px-6 ${edge}`}
        >
          <input
            ref={picker}
            type="file"
            accept={FILE_ACCEPT}
            className="hidden"
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {file ? (
            <span className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-lg border border-black/15 py-1 pl-2.5 pr-1 text-[13px] dark:border-white/15">
              <Paperclip size={13} className={`shrink-0 ${muted}`} />
              <span className="truncate font-medium">{file.name}</span>
              <span className={`shrink-0 text-xs ${muted}`}>{sizeOf(file.size)}</span>
              <button
                type="button"
                onClick={() => setFile(null)}
                aria-label={`Remove ${file.name}`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-black/[0.06] dark:hover:bg-white/[0.1]"
              >
                <X size={14} />
              </button>
            </span>
          ) : (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => picker.current?.click()}
              title={FILE_RULE}
            >
              <Paperclip size={13} />
              Attach a file
            </Button>
          )}

          <div className="ml-auto flex items-center gap-2">
            {started && (
              <Button type="button" variant="ghost" onClick={clear} disabled={busy}>
                Cancel
              </Button>
            )}
            <Button type="submit" loading={busy}>
              Create post
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
