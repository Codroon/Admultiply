import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { KitSheet } from "@/components/kit/sheet";

export const metadata: Metadata = {
  title: "Kit · AdMultiply",
  robots: { index: false, follow: false },
};

/* The kit on one page, in both themes, drawn with the real components so
   what is approved here is what the screens are built from.

   It is a working page for whoever is building, not part of the product, so
   it only exists when SHOW_KIT is set at build time. Without it this is the
   same 404 as any address that was never there. */
export default function KitPage() {
  if (!process.env.SHOW_KIT) notFound();

  const surface =
    "bg-[var(--color-canvas)] text-[var(--color-ink)] dark:bg-[var(--color-canvas-dark)] dark:text-[var(--color-ink-dark)]";

  return (
    <>
      <div id="kit-light" className={`ws-light ${surface}`}>
        <KitSheet tone="Light" />
      </div>
      <div id="kit-dark" className={`ws-dark ${surface}`}>
        <KitSheet tone="Dark" />
      </div>
    </>
  );
}
