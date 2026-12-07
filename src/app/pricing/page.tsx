import type { Metadata } from "next";
import { Nav } from "@/components/landing/nav";
import { Pricing } from "@/components/landing/pricing";
import { PricingFaq } from "@/components/dashboard/pricing-faq";
import { FinalCta } from "@/components/landing/final-cta";
import { Footer } from "@/components/landing/footer";
import { TOKEN_RULE } from "@/lib/plans";

/* The pricing page, on its own address so it can be linked to directly.

   Nothing on it is new: the plan grid is the landing page's, the plans come
   from lib/plans like everywhere else, and the questions are the ones Billing
   answers. It is noindex for the same reason /preview is: until launch the
   public homepage is the waitlist, which promises launch pricing, so prices
   should not turn up in search yet. Drop the robots line at launch. */
export const metadata: Metadata = {
  title: "AdMultiply, Pricing",
  description:
    "Whether you're a creator, brand or agency, there's an AdMultiply plan to help you beat creative fatigue and maximise ROI.",
  robots: { index: false, follow: false },
};

export default function PricingPage() {
  return (
    <main className="pt-10 sm:pt-12">
      <Nav />
      <Pricing />
      <div className="-mt-10 px-6 pb-20 lg:-mt-16 lg:px-12 lg:pb-28">
        <p className="mx-auto max-w-2xl text-center text-sm text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
          {TOKEN_RULE}. Downloads are unlocked by your plan, never by tokens.
        </p>
        <div className="mx-auto mt-16 max-w-3xl">
          <PricingFaq onSite />
        </div>
      </div>
      <FinalCta />
      <Footer />
    </main>
  );
}
