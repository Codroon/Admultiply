"use client";

import Image from "next/image";

/* Start from an example.

   A row of the kinds of ad that work well here. Picking one does not upload
   anything: it takes the customer to the upload box and lights it up, so the
   next thing they do is choose their own video.

   The names and pictures are stand ins until the real set is supplied. */
/* `at` is where the square crop sits on the picture. These are tall frames
   with captions burned in near the bottom, and the crop is placed to leave
   the captions out. */
const EXAMPLES = [
  { name: "Tutorial", src: "/product/hero/source.jpg", at: "50% 0%" },
  { name: "Lifestyle", src: "/product/hero/cut-1.jpg", at: "50% 25%" },
  { name: "Montage", src: "/product/hero/cut-2.jpg", at: "50% 40%" },
  { name: "Testimonial", src: "/product/hero/cut-3.jpg", at: "50% 25%" },
];

export function Examples({ onPick }: { onPick: () => void }) {
  return (
    <section aria-labelledby="examples-title">
      <h2
        id="examples-title"
        className="text-sm text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]"
      >
        Start from an example
      </h2>
      {/* A swipeable row on a phone, four across from tablet up. */}
      <div className="-mx-4 mt-3 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-4 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0">
        {EXAMPLES.map((ex) => (
          <button
            key={ex.name}
            type="button"
            onClick={onPick}
            className="group w-[42%] shrink-0 snap-start rounded-xl text-left outline-offset-4 focus-visible:outline-2 focus-visible:outline-brand-500 sm:w-auto"
          >
            <span className="relative block aspect-square overflow-hidden rounded-xl bg-black/[0.06] ring-1 ring-black/[0.08] dark:bg-white/[0.06] dark:ring-white/[0.1]">
              <Image
                src={ex.src}
                alt=""
                fill
                sizes="(min-width: 640px) 220px, 42vw"
                style={{ objectPosition: ex.at }}
                className="object-cover transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
              />
            </span>
            <span className="mt-2.5 block text-sm font-medium">{ex.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
