import { Hero } from "@/components/landing/hero";
import { HowItWorks } from "@/components/landing/how-it-works";
import { ScaleCta } from "@/components/landing/scale-cta";
import { Pricing } from "@/components/landing/pricing";
import { Faq } from "@/components/landing/faq";
import { FinalCta } from "@/components/landing/final-cta";
import { Footer } from "@/components/landing/footer";

/* The homepage is the landing page, since launch.

   Before that it was the waitlist, with this page parked at /preview. The
   waitlist is archived, not deleted: its screens are still in
   components/waitlist, the addresses it collected are in the admin, and
   /preview and /waitlist both land here (see next.config.ts).

   The title and description are the site's own, set in the root layout.

   Two things the old page had are left out on purpose, and both are the
   client's to bring back. The strip of numbers in the hero (ads multiplied,
   marketers, a rating) had no source. The testimonials were placeholders
   written about a different product. Neither can go on a public page until
   there are real ones. */
export default function HomePage() {
  return (
    <main className="site">
      <Hero />
      <HowItWorks />
      <ScaleCta />
      <Pricing />
      <Faq />
      <FinalCta />
      <Footer />
    </main>
  );
}
