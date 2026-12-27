"use client";

import { motion } from "framer-motion";
import { viewportOnce } from "@/lib/motion";
import { FaqList } from "./faq-list";

/* NOTE: draft FAQ copy, to be confirmed with the client.

   One question that used to be here is left out on purpose: "Do you use my
   content to train your AI?". Its draft answer said uploads may be used to
   improve the product, and the Privacy Policy (section 5) says we do not
   train our own models on customer video. A public page cannot say both.
   Which one is true is the client's decision; when it is made, the question
   goes back in with the answer that matches the policy. */
const faqs = [
  {
    q: "How does AdMultiply work?",
    a: "Upload one of your best-performing video ads and AdMultiply AI generates three fresh, high-converting micro variations in seconds, with no editing skills required.",
  },
  {
    q: "What is a video token?",
    a: "Each token lets you repurpose one winning ad into new micro variations. Tokens refresh every month based on your plan, and unused tokens don't roll over. The one exception is your first move from Free to a paid plan: the free tokens you have left are added to your first month.",
  },
  {
    q: "What video formats and lengths are supported?",
    a: "You can upload standard formats like MP4 and MOV, up to roughly 1.5 minutes long. We recommend uploading your highest-performing creative for the best results.",
  },
  {
    q: "Will my videos have a watermark?",
    a: "Only on the Free plan. Every paid plan exports hi-res, watermark-free videos ready to run across TikTok, Reels and YouTube Shorts.",
  },
  {
    q: "Can I cancel or change my plan anytime?",
    a: "Yes. You can upgrade, downgrade or cancel at any time from your billing settings, with no lock-in and no hidden fees.",
  },
];

export function Faq() {
  return (
    <section id="faq" className="scroll-mt-24 px-4 py-20 sm:px-6 lg:py-28">
      <div className="mx-auto max-w-[1240px]">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={viewportOnce}
          transition={{ duration: 0.5 }}
          className="max-w-2xl"
        >
          <h2 className="headline">Frequently asked questions</h2>
          <p className="mt-4 text-base text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)] sm:text-lg">
            Everything you need to know about repurposing ads with AdMultiply.
          </p>
        </motion.div>

        <div className="mt-10 sm:mt-14">
          <FaqList items={faqs} />
        </div>
      </div>
    </section>
  );
}
