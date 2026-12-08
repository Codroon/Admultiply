import type { Metadata } from "next";
import { Nav } from "@/components/landing/nav";
import { Pricing } from "@/components/landing/pricing";
import { ComparePlans } from "@/components/landing/compare-plans";
import { FaqList } from "@/components/landing/faq-list";
import { FinalCta } from "@/components/landing/final-cta";
import { Footer } from "@/components/landing/footer";
import { pricingFaqs } from "@/lib/pricing-faq";

/* The pricing page, on its own address so it can be linked to directly.

   Top to bottom: the six plans as cards, the same six side by side in a
   table whose top row stays on screen, the pricing questions, and the way
   in. The plans come from lib/plans like everywhere else and the questions
   from lib/pricing-faq, so nothing here can drift from what Billing says. */
export const metadata: Metadata = {
  title: "AdMultiply, Pricing",
  description:
    "Whether you're a creator, brand or agency, there's an AdMultiply plan to help you beat creative fatigue and maximise ROI.",
};

export default function PricingPage() {
  return (
    <main className="site pt-16 sm:pt-20">
      <Nav />
      <Pricing page />
      <ComparePlans />

      <section className="px-4 pb-20 sm:px-6 lg:pb-28">
        <div className="mx-auto max-w-[1240px]">
          <h2 className="headline">Pricing FAQ</h2>
          <div className="mt-10 sm:mt-14">
            <FaqList items={pricingFaqs(true)} />
          </div>
        </div>
      </section>

      <FinalCta />
      <Footer />
    </main>
  );
}
