import type { Metadata } from "next";
import Link from "next/link";
import {
  Facts,
  LegalPage,
  Mail,
  Rules,
  Term,
  TwoSides,
  type LegalSection,
} from "@/components/legal/legal";
import { COMPANY, REGISTERED_ROWS } from "@/lib/company";

export const metadata: Metadata = {
  title: "Terms of Service · AdMultiply",
  description:
    "The terms that apply when you use AdMultiply to turn a video ad into short variations.",
};

/* DRAFT FOR LEGAL REVIEW. Written to describe the product as it actually
   behaves, in plain English, but not checked by a solicitor. A lawyer should
   confirm, at minimum: the liability cap in "Our responsibility to you" and
   the governing law in "The law that applies" (England and Wales, which is
   where the company is registered).

   The company is named in full in the intro and in "Who these terms are
   with". Everywhere else on this page AdMultiply means the product. UK law
   also wants the registered office address shown on the site: it goes in
   lib/company.ts and appears here once it is filled in.

   Positions that are the client's, because they are policy and not fact:
   unused tokens do not roll over, except the free ones on the first move to a
   paid plan ("Plans and tokens", which matches both FAQs and
   supabase/migrations/0007_free_tokens_carry.sql), and refunds. The refund position is no longer a guess: the
   client supplied the Refund and Cancellation Policy on 16 December 2026,
   and "Paid plans, cancelling and refunds" says the same things in short
   and links to it. Keep the two in step.

   "Who you pay" describes Stripe's Managed Payments, where Link is the seller
   on record. It has to go if lib/billing ever stops asking for that.

   The first section is a summary of clauses further down. Every row of it
   has to stay true to the section it comes from. */

const SECTIONS: LegalSection[] = [
  {
    id: "both-sides",
    title: "What we commit to, and what we ask of you",
    body: (
      <>
        <p>
          The short version, before the detail. Every line here is explained
          in the sections below.
        </p>
        <TwoSides
          left="We commit to"
          right="We ask you to"
          rows={[
            [
              "Keeping your card details with our payment provider. We never see or store your full card number.",
              "Be at least 18, and give us accurate details.",
            ],
            [
              "Returning your token if a job fails because of a problem on our side.",
              "Upload only what you own or have permission to use.",
            ],
            [
              "Letting you cancel at any time. Your plan stays active until the end of the period you have paid for.",
              "Check every micro ad before you publish it.",
            ],
            [
              "Not selling your content, and not showing it to other customers.",
              "Keep your own copy of anything that matters to you.",
            ],
            [
              "Telling you before a change affects a plan you are paying for.",
              "Tell us if you think someone else has access to your account.",
            ],
          ]}
        />
      </>
    ),
  },
  {
    id: "who-we-are",
    title: "Who these terms are with",
    body: (
      <>
        <p>
          {COMPANY.legalName} (<Term>we</Term>, <Term>us</Term>) is a private
          limited company registered in {COMPANY.registeredIn}. We run{" "}
          {COMPANY.site} and the {COMPANY.name} service.
        </p>
        <Facts
          rows={[
            ["Company", COMPANY.legalName],
            ...REGISTERED_ROWS,
            ["Based in", COMPANY.country],
            ["Website", COMPANY.site],
            ["General questions", <Mail key="hello" to={COMPANY.hello} />],
            ["Billing and refunds", <Mail key="support" to={COMPANY.support} />],
            ["Privacy", <Mail key="privacy" to={COMPANY.privacy} />],
          ]}
        />
      </>
    ),
  },
  {
    id: "what-it-does",
    title: "What AdMultiply does",
    body: (
      <p>
        You upload a video ad. AdMultiply uses AI to analyse it and produce
        short vertical variations of it, which we call micro ads. The micro
        ads are generated automatically, so you are responsible for checking
        them before you publish them anywhere.
      </p>
    ),
  },
  {
    id: "your-account",
    title: "Your account",
    body: (
      <Rules
        items={[
          "You must be at least 18 and able to enter into a contract.",
          "The details you give us must be accurate.",
          "Sign in codes are sent to your email address, so keep that inbox secure. You are responsible for what happens under your account.",
          <>
            If you think someone else has access to your account, tell us at{" "}
            <Mail to={COMPANY.hello} />.
          </>,
        ]}
      />
    ),
  },
  {
    id: "plans-and-tokens",
    title: "Plans and tokens",
    body: (
      <>
        <p>
          Each upload uses one token and produces up to three micro ads. Your
          plan sets how many tokens you receive each month and what you can
          download, including whether downloads carry an AdMultiply watermark.
          Tokens are added at the start of each monthly period and unused
          tokens do not carry over to the next one. There is one exception.
          The first time you move from the Free plan to a paid plan, the free
          tokens you have left are added to your first month.
        </p>
        <p>
          If a job fails because of a problem on our side, the token is
          returned to you. We may change what a plan includes. If a change
          affects a plan you are paying for, we will tell you before it takes
          effect.
        </p>
      </>
    ),
  },
  {
    id: "paid-plans",
    title: "Paid plans, cancelling and refunds",
    body: (
      <>
        <p>
          Paid plans are subscriptions, billed through our payment provider.
          Subscription fees are charged in advance and renew automatically at
          the end of each billing period unless you cancel. The price and the
          billing period are shown to you before you pay.
        </p>
        <Facts
          rows={[
            [
              "Who you pay",
              `Payments are handled by Stripe. The official seller for your payment is Link, which is part of Stripe. Link collects the money, adds any VAT or sales tax that applies and sends your receipt, so you will see its name on your receipt and your bank statement. ${COMPANY.legalName} provides the service itself.`,
            ],
            [
              "Cancelling",
              "At any time, in your account settings. Cancelling takes effect at the end of your current billing period, and your plan stays active until then. No further payments are taken unless you subscribe again.",
            ],
            [
              "Refunds",
              "Except where the law requires otherwise, payments are not refundable. We do not give refunds or credits for part of a billing period, unused tokens, inactivity or a change of mind.",
            ],
            [
              "Billing errors",
              <>
                If you think you have been charged in error or more than once,
                or a significant technical issue has stopped you using the
                service, write to <Mail to={COMPANY.support} />. We review
                each request.
              </>,
            ],
          ]}
        />
        <p>
          The full rules are in our{" "}
          <Link href="/refund-policy">Refund and Cancellation Policy</Link>.
          Nothing in these terms affects your legal rights.
        </p>
      </>
    ),
  },
  {
    id: "your-content",
    title: "Your content",
    body: (
      <>
        <p>
          You keep all rights in the videos you upload and in the micro ads
          made from them.
        </p>
        <p>
          You give us permission to store, process, edit and reproduce your
          content only as far as needed to run the service for you. That
          includes sending it to the AI providers that analyse and transcribe
          it, who are named in our <Link href="/privacy">Privacy Policy</Link>.
        </p>
        <p>
          We do not sell your content, we do not show it to other customers,
          and we do not use it in our own marketing without your permission.
        </p>
      </>
    ),
  },
  {
    id: "not-allowed",
    title: "What you must not do",
    body: (
      <>
        <Rules
          items={[
            "Upload anything you do not own or have permission to use. That includes the footage, the music, and the image and voice of anyone who appears in it.",
            "Upload anything unlawful, infringing, deceptive or harmful.",
            "Try to break, overload or copy the service, or get around its limits, including plan limits and watermarks.",
            "Resell access to the service or share one account between several businesses.",
          ]}
        />
        <p>We may remove content or suspend an account that breaks these rules.</p>
      </>
    ),
  },
  {
    id: "ai-output",
    title: "AI generated output",
    body: (
      <p>
        Micro ads, captions and analysis are produced by AI and can contain
        mistakes. We do not promise that any micro ad will perform in a
        particular way, be approved by an advertising platform, or be free of
        errors. Before you publish, check that the result is accurate and that
        it follows the rules of the platform you are using and the law on
        advertising where you operate.
      </p>
    ),
  },
  {
    id: "keeping-your-videos",
    title: "Keeping your videos",
    body: (
      <p>
        We store your uploads and micro ads so you can download them again,
        but AdMultiply is not a backup service. Keep your own copy of anything
        that matters to you.
      </p>
    ),
  },
  {
    id: "availability",
    title: "Availability and changes",
    body: (
      <p>
        We work to keep AdMultiply running, but we do not guarantee that it
        will always be available or free of faults. We may change, add or
        remove features as the product develops.
      </p>
    ),
  },
  {
    id: "ending-your-account",
    title: "Ending your account",
    body: (
      <p>
        You can stop using AdMultiply at any time, and you can ask us to
        delete your account by emailing <Mail to={COMPANY.privacy} />. We may
        suspend or close an account that breaks these terms. When an account
        is closed, we delete its content as described in our{" "}
        <Link href="/privacy">Privacy Policy</Link>.
      </p>
    ),
  },
  {
    id: "our-rights",
    title: "Our rights in the service",
    body: (
      <p>
        The AdMultiply name, website and software belong to us. These terms
        give you the right to use the service, not to copy it or build a
        competing product from it.
      </p>
    ),
  },
  {
    id: "our-responsibility",
    title: "Our responsibility to you",
    body: (
      <>
        <p>
          Nothing in these terms limits our liability for death or personal
          injury caused by our negligence, for fraud, or for anything else
          that the law does not allow us to limit.
        </p>
        <p>
          Apart from that, we are not responsible for loss of profit, loss of
          business, wasted advertising spend, or any indirect loss arising
          from your use of the service. Our total liability to you is limited
          to the amount you paid us in the 12 months before the claim, or £100
          if that is greater.
        </p>
        <p>
          If you are using AdMultiply as a consumer, you have legal rights
          that these terms do not remove.
        </p>
      </>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We may update these terms. The date at the top shows when they last
        changed, and if a change is significant we will email you before it
        takes effect. Continuing to use the service after a change means you
        accept the new terms.
      </p>
    ),
  },
  {
    id: "law",
    title: "The law that applies",
    body: (
      <p>
        These terms are governed by the law of England and Wales, and its
        courts will deal with any dispute. If you are a consumer living in
        Scotland or Northern Ireland, you can also bring a claim in your local
        courts.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <Facts
        rows={[
          ["About these terms", <Mail key="hello" to={COMPANY.hello} />],
          [
            "Subscriptions, cancellations and refunds",
            <Mail key="support" to={COMPANY.support} />,
          ],
          ["Your data", <Mail key="privacy" to={COMPANY.privacy} />],
        ]}
      />
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalPage
      path="/terms"
      title="Terms of Service"
      updated="28 December 2026"
      intro={
        <p>
          These terms are the agreement between you and {COMPANY.legalName}{" "}
          for using admultiply.io and the AdMultiply service. By creating an
          account or using the service you agree to them. If you use AdMultiply
          for a business, you confirm you are allowed to agree on its behalf.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
