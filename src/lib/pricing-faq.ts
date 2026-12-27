import { firstHdPlan } from "@/lib/plans";

/* Pricing FAQ, at the client's request, for people reading the plan grid and
 * hesitating.
 *
 * NOTE FOR REVIEW: the answers below are drawn from how the product actually
 * behaves today, but three of them are policy rather than code and need the
 * client's sign-off before launch: whether unused tokens roll over (they do
 * not, except that free ones left over come along on the first move to a paid
 * plan, which the client asked for on 25 December 2026), whether there will
 * ever be a pay-per-video option, and the refund position, which is why no
 * refund question is answered here rather than guessed at.
 *
 * One item is deliberately absent from her reference screenshot's list:
 * "Can I see a demo of the product" is answered by the free tier, so it points
 * there rather than at a sales call we do not run.
 */

const entry = firstHdPlan();

/* Shown in Billing and on the public pricing page. One answer names where
   the plan is changed, which is "this page" only in Billing. */
export const pricingFaqs = (onSite: boolean): { q: string; a: string }[] => [
  {
    q: "Can I see a demo of the product?",
    a: "The Free plan is the demo. It gives you three tokens a month, which is three winning ads turned into nine micro-ads, with no card required. The only limits are that the videos are low-res and carry an AdMultiply watermark.",
  },
  {
    q: "What happens if I go over my plan's monthly limit?",
    a: "Nothing breaks and nothing is charged. You simply cannot start a new upload until your tokens refresh at the start of your next cycle, or until you move to a plan with more of them. Everything already in your library stays available to download.",
  },
  {
    q: "Do unused tokens roll over into the next month?",
    a: "No. Tokens refresh at the start of each billing cycle and unused ones do not carry over, so it is worth picking the plan that matches what you actually upload rather than the largest one. There is one exception. The first time you move from Free to a paid plan, the free tokens you have left are added to your first month.",
  },
  {
    q: "Can I upgrade my account at any time?",
    a: "Yes, and it applies immediately. Upgrading also unlocks everything you have already generated, so your existing micro-ads become hi-res and watermark free without being re-cut and without costing another token.",
  },
  {
    q: "Can I pay per video?",
    a: "Not at the moment. AdMultiply is sold as a monthly plan, and each plan shows its effective cost per repurposed video so you can see what you are paying either way.",
  },
  {
    q: "Can I cancel at any time?",
    a: `Yes. You can upgrade, downgrade or cancel whenever you like from ${
      onSite ? "Billing & Plan in your dashboard" : "this page"
    }. There is no lock-in and no cancellation fee, and you keep access until the end of the period you have paid for.`,
  },
  {
    q: "How do I get rid of the watermark?",
    a: `Move to ${entry.name} or above. It is $${entry.price} a month, and it also switches your videos from low-res to hi-res.`,
  },
];
