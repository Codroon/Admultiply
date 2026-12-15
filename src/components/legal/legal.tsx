import type { ReactNode } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { LEGAL_PAGES } from "@/lib/company";
import { LegalSummary } from "./legal-summary";

/* The shared layout of the legal pages: Terms of Service, Privacy Policy,
   and the Refund and Cancellation Policy.

   These pages are read by three audiences who never read the rest of the
   site the same way: a customer checking one clause, a payment provider's
   reviewer checking the page exists and says who we are, and a lawyer. So
   every page has the same bones and only the words differ: a title block,
   numbered sections that can be pointed at, and a Summary list beside them
   that stays in view and marks the section being read. Each page passes its
   sections as data. */

export type LegalSection = { id: string; title: string; body: ReactNode };

const muted = "text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]";
const ink = "text-[var(--color-ink)] dark:text-white";
const hairline = "border-black/[0.1] dark:border-white/[0.12]";
const pad = (i: number) => String(i + 1).padStart(2, "0");

export function LegalPage({
  path,
  title,
  updated,
  intro,
  sections,
}: {
  /** This page's own address, so it is left out of the documents it links to. */
  path: string;
  title: string;
  /** Written out, since "13/11" and "11/13" are different days to half the world. */
  updated: string;
  intro: ReactNode;
  sections: LegalSection[];
}) {
  const items = sections.map(({ id, title }) => ({ id, title }));
  const related = LEGAL_PAGES.filter((p) => p.href !== path);

  return (
    <div className="mx-auto grid w-full max-w-[1240px] grid-cols-1 gap-x-20 px-5 pb-20 pt-32 sm:px-8 sm:pb-28 sm:pt-40 lg:grid-cols-[minmax(0,1fr)_300px]">
      <article className="min-w-0">
        <header className="max-w-[720px]">
          <p className={`label-caps ${muted}`}>Legal</p>
          <h1 className="headline mt-5 text-balance">{title}</h1>
          <p className="mt-5 text-lg font-medium tracking-[-0.01em]">Last updated: {updated}</p>
          <div className={`legal-intro mt-7 flex flex-col gap-4 text-lg leading-[1.65] ${muted}`}>
            {intro}
          </div>
        </header>

        {/* Phones and narrow windows: the same list, folded away under the intro. */}
        <details className="group mt-10 max-w-[720px] rounded-xl bg-white ring-1 ring-black/[0.08] dark:bg-[var(--color-surface-dark-card)] dark:ring-white/[0.08] lg:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 [&::-webkit-details-marker]:hidden">
            <span className={`label-caps ${muted}`}>Summary</span>
            <span className={`flex items-center gap-2 text-[13px] ${muted}`}>
              {sections.length} sections
              <Plus size={14} strokeWidth={1.75} className="transition-transform group-open:rotate-45" />
            </span>
          </summary>
          <div className="px-5 pb-3">
            <LegalSummary items={items} track={false} />
          </div>
        </details>

        {sections.map((s, i) => (
          <section
            key={s.id}
            id={s.id}
            aria-labelledby={`${s.id}-title`}
            className={`mt-12 max-w-[720px] scroll-mt-24 border-t pt-12 sm:mt-16 sm:pt-16 ${hairline}`}
          >
            <span className={`label-caps block ${muted}`}>{pad(i)}</span>
            <h2
              id={`${s.id}-title`}
              className="mt-3.5 text-balance font-[family-name:var(--font-display)] text-[clamp(1.625rem,2.7vw,2.125rem)] font-medium leading-[1.12] tracking-[-0.028em]"
            >
              {s.title}
            </h2>
            <div className="legal-body mt-5">{s.body}</div>
          </section>
        ))}

        <nav aria-label="Related documents" className="mt-16 max-w-[720px] sm:mt-24">
          <p className={`label-caps ${muted}`}>Related documents</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {related.map((r) => (
              <Link
                key={r.href}
                href={r.href}
                className="flex flex-col gap-1.5 rounded-xl bg-white px-5 py-[18px] ring-1 ring-black/[0.08] transition-shadow hover:ring-black/25 dark:bg-[var(--color-surface-dark-card)] dark:ring-white/[0.08] dark:hover:ring-white/30"
              >
                <span className="text-[15px] font-semibold">{r.label}</span>
                <span className={`text-[13px] leading-normal ${muted}`}>{r.note}</span>
              </Link>
            ))}
          </div>
        </nav>
      </article>

      <aside className="relative hidden lg:block">
        <nav aria-label="Summary" className="sticky top-28 flex max-h-[calc(100dvh-9rem)] flex-col">
          <p className={`label-caps mb-4 ${muted}`}>Summary</p>
          <LegalSummary items={items} />
        </nav>
      </aside>
    </div>
  );
}

/* A label and its value on each row: who we are, how billing works. */
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className={`border-t ${hairline}`}>
      {rows.map(([label, value]) => (
        <div
          key={label}
          className={`grid gap-1 border-b py-4 sm:grid-cols-[190px_minmax(0,1fr)] sm:gap-6 ${hairline}`}
        >
          <dt className={`label-caps sm:pt-1.5 ${muted}`}>{label}</dt>
          <dd className={`leading-[1.6] ${ink}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/* Two columns read across, row by row: what one side does and what the
   other does. On a phone the columns stack and each cell carries its label. */
export function TwoSides({
  left,
  right,
  rows,
}: {
  left: string;
  right: string;
  rows: [ReactNode, ReactNode][];
}) {
  return (
    <div role="table">
      <div role="row" className="hidden grid-cols-2 gap-10 pb-3.5 sm:grid">
        <span role="columnheader" className={`label-caps ${muted}`}>
          {left}
        </span>
        <span role="columnheader" className={`label-caps ${muted}`}>
          {right}
        </span>
      </div>
      {rows.map(([a, b], i) => (
        <div
          role="row"
          key={i}
          className={`grid gap-3.5 border-t py-5 leading-[1.55] last:border-b sm:grid-cols-2 sm:gap-10 ${hairline}`}
        >
          <p role="cell" className={`font-medium ${ink}`}>
            <span className={`label-caps mb-1 block font-normal sm:hidden ${muted}`}>{left}</span>
            {a}
          </p>
          <p role="cell">
            <span className={`label-caps mb-1 block sm:hidden ${muted}`}>{right}</span>
            {b}
          </p>
        </div>
      ))}
    </div>
  );
}

/* A plain list with hairline rows, for rules that are read one at a time. */
export function Rules({ items }: { items: ReactNode[] }) {
  return (
    <ul className={`border-t ${hairline}`}>
      {items.map((item, i) => (
        <li key={i} className={`relative border-b py-3.5 pl-7 leading-[1.6] ${hairline}`}>
          <span aria-hidden className="absolute left-0.5 top-[1.55rem] h-px w-2.5 bg-current opacity-50" />
          {item}
        </li>
      ))}
    </ul>
  );
}

/* The term being defined, in ink so it stands out of the sentence defining
   it. The colour comes from `.legal-body strong` in globals.css. */
export function Term({ children }: { children: ReactNode }) {
  return <strong>{children}</strong>;
}

export function Mail({ to }: { to: string }) {
  return <a href={`mailto:${to}`}>{to}</a>;
}
