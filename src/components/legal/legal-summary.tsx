"use client";

import { useEffect, useRef, useState } from "react";

/* The numbered list of a legal page's sections.

   Beside the text on a wide screen it stays in view and marks the section
   being read. On a phone the same list is folded away under the intro, with
   nothing marked: there it is a way to jump, not a place marker. */

type Item = { id: string; title: string };

const pad = (i: number) => String(i + 1).padStart(2, "0");

/* How far down the window a heading may be and still count as the one being
   read. A little more than where a jump to a section leaves its heading. */
const LINE = 140;

export function LegalSummary({ items, track = true }: { items: Item[]; track?: boolean }) {
  const [active, setActive] = useState<string | null>(track ? (items[0]?.id ?? null) : null);
  const list = useRef<HTMLOListElement>(null);
  const key = items.map((i) => i.id).join("|");

  /* The last heading to have passed the line is the section being read.
     Worked out from positions on scroll, so a short section counts too. */
  useEffect(() => {
    if (!track) return;
    const ids = key.split("|");
    let frame = 0;

    const read = () => {
      frame = 0;
      let current = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= LINE) current = id;
      }
      setActive(current);
    };
    const ask = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };

    ask();
    window.addEventListener("scroll", ask, { passive: true });
    window.addEventListener("resize", ask);
    return () => {
      window.removeEventListener("scroll", ask);
      window.removeEventListener("resize", ask);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [key, track]);

  /* On a short window the list scrolls inside itself. Keep the marked entry
     in view. */
  useEffect(() => {
    const box = list.current;
    const link = box?.querySelector<HTMLElement>('a[aria-current="true"]');
    if (!box || !link || box.scrollHeight <= box.clientHeight) return;
    const top = link.offsetTop - box.offsetTop;
    if (top < box.scrollTop + 8) box.scrollTop = Math.max(0, top - 8);
    else if (top + link.offsetHeight > box.scrollTop + box.clientHeight - 8)
      box.scrollTop = top + link.offsetHeight - box.clientHeight + 8;
  }, [active]);

  return (
    <ol
      ref={list}
      className={
        track
          ? "overflow-y-auto border-l border-black/[0.1] [scrollbar-width:none] dark:border-white/[0.12] [&::-webkit-scrollbar]:hidden"
          : ""
      }
    >
      {items.map((item, i) => {
        const on = active === item.id;
        return (
          <li key={item.id}>
            {/* The mark moves with the scroll at once, so the colours do not
                fade from one entry to the next. */}
            <a
              href={`#${item.id}`}
              aria-current={on ? "true" : undefined}
              className={`-ml-px flex items-baseline gap-3.5 border-l-2 py-2 text-sm font-medium leading-snug ${
                track ? "pl-[18px]" : "border-transparent pl-0"
              } ${
                on
                  ? "border-brand-500 text-[var(--color-ink)] dark:text-white"
                  : "border-transparent text-[var(--color-ink-muted)] hover:text-[var(--color-ink)] dark:text-[var(--color-ink-dark-muted)] dark:hover:text-white"
              }`}
            >
              <span className="label-caps min-w-4 flex-none">{pad(i)}</span>
              <span>{item.title}</span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}
