import type { Metadata } from "next";
import {
  Facts,
  LegalPage,
  Mail,
  Rules,
  Term,
  type LegalSection,
} from "@/components/legal/legal";
import { COMPANY } from "@/lib/company";

export const metadata: Metadata = {
  title: "Privacy Policy · AdMultiply",
  description:
    "What personal data AdMultiply collects, why, who it is shared with, and the rights you have over it.",
};

/* DRAFT FOR LEGAL REVIEW. Every statement of fact below was checked against
   the code on 16 December 2026, and it has to stay true, so when the product
   changes this page changes with it:

   - "Who we share it with" names every outside service that touches personal
     data. Adding one (analytics and error monitoring are planned) means
     adding it here first. Cloudflare was added on 7 December 2026, when the
     videos moved from Railway's own disk to Cloudflare R2, and it now also
     sits in front of the website.
   - "What we collect" gained Product feedback on 16 December 2026. A post is
     shown to every signed in customer without the author's name, and a file
     attached to it opens only for its author and for staff (see
     api/feedback). If either of those changes, that row changes.
   - "Cookies and browser storage" says there are no analytics or advertising
     cookies. That is true today and is the reason the site needs no cookie
     banner. The day an analytics script is added, UK law (PECR) wants
     consent before it runs.
   - "Your videos and AI" says we do not train our own models on customer
     video. The landing page once had an FAQ answer that said the opposite.
     It was taken off the page for that reason, and it must not come back
     with that wording unless this section changes too. The client decides.
   - "How long we keep it" still promises that waitlist details are kept
     until AdMultiply opens or the person unsubscribes. AdMultiply is open
     now and the waitlist is closed, so the client has to decide what
     happens to those addresses.

   A solicitor should confirm the legal bases in "Our legal reasons for using
   it" and the transfer wording in "Where your data is processed". Most UK
   businesses that handle personal data also have to register with the ICO
   and pay its data protection fee. */

const SECTIONS: LegalSection[] = [
  {
    id: "who-we-are",
    title: "Who is responsible for your data",
    body: (
      <>
        <p>
          {COMPANY.name} (<Term>we</Term>, <Term>us</Term>) is a business
          based in the {COMPANY.country}. We run {COMPANY.site} and the{" "}
          {COMPANY.name} service, and we are the controller of the personal
          data described here.
        </p>
        <Facts
          rows={[
            ["Controller", COMPANY.legalName || COMPANY.name],
            ...(COMPANY.registeredOffice
              ? ([["Registered office", COMPANY.registeredOffice]] as [string, string][])
              : []),
            ["Based in", COMPANY.country],
            ["About your data", <Mail key="privacy" to={COMPANY.privacy} />],
          ]}
        />
      </>
    ),
  },
  {
    id: "what-we-collect",
    title: "What we collect",
    body: (
      <Facts
        rows={[
          [
            "Account details",
            "Your email address, and your name if you give it. If you sign in with Google, Google shares your name, email address and profile picture with us. If you set a password, it is stored in a form we cannot read.",
          ],
          [
            "Your content",
            "The videos you upload, including any people and voices in them, and what we generate from them: micro ads, transcripts and analysis.",
          ],
          [
            "Account activity",
            "Your plan, your token balance, the uploads you have made, and records of when you signed in.",
          ],
          [
            "Product feedback",
            "What you post on the Product feedback page, your votes, and any file you attach. Other signed in customers can read your post, but not who wrote it. A file you attach can only be opened by you and by us.",
          ],
          [
            "Waitlist details",
            "If you joined the waitlist, your email address, your company name if you gave it, and your answers to our short survey.",
          ],
          [
            "Technical data",
            "Your IP address and basic browser and device information, which our hosting providers record in their logs.",
          ],
          [
            "Payment details",
            "When you buy a paid plan, payment is handled by our payment provider, Stripe. We never see or store your full card number. We receive confirmation that you paid, which plan you chose, and your billing contact details.",
          ],
          ["Messages", "Anything you send us by email."],
        ]}
      />
    ),
  },
  {
    id: "how-we-use-it",
    title: "How we use it",
    body: (
      <Rules
        items={[
          "To create your account and sign you in.",
          "To turn the videos you upload into micro ads and keep them available for you to download.",
          "To send you emails the service needs, such as sign in codes and notices that your micro ads are ready.",
          "To keep track of your plan and tokens, and to take payment for paid plans.",
          "To run the Product feedback page, where customers post requests and vote on them.",
          "To keep the service secure and prevent misuse.",
          "To answer you when you contact us.",
          "To tell waitlist members when AdMultiply is open.",
        ]}
      />
    ),
  },
  {
    id: "legal-reasons",
    title: "Our legal reasons for using it",
    body: (
      <>
        <p>UK data protection law requires us to have a reason. Ours are:</p>
        <Facts
          rows={[
            [
              "Contract",
              "We need your account details and your content to provide the service you signed up for.",
            ],
            [
              "Legitimate interests",
              "Keeping the service secure, preventing misuse, replying to your messages, and improving the product from the feedback you post.",
            ],
            [
              "Consent",
              "Emails to the waitlist. You can withdraw consent at any time by writing to us, or with the unsubscribe link in any of those emails.",
            ],
            ["Legal obligation", "Keeping the financial records the law requires."],
          ]}
        />
      </>
    ),
  },
  {
    id: "who-we-share-it-with",
    title: "Who we share it with",
    body: (
      <>
        <p>
          We do not sell your personal data, and we do not share your videos
          with other customers. We use the following companies to run the
          service, and each one only receives what it needs to do its job:
        </p>
        <Facts
          rows={[
            ["Supabase", "Stores account details and product feedback, and signs you in."],
            ["Vercel", "Hosts the website."],
            ["Railway", "Runs the video processing."],
            ["Cloudflare", "Stores your uploads and micro ads, and protects the website."],
            ["TwelveLabs", "Analyses what is shown in your video."],
            ["OpenAI", "Transcribes the audio of your video and helps plan the cuts."],
            ["Resend", "Sends our emails."],
            ["Google", "Only if you choose to sign in with Google."],
            ["Stripe", "Takes payment when you buy a paid plan."],
          ]}
        />
        <p>
          We may also disclose data if the law requires us to, or to protect
          our legal rights.
        </p>
      </>
    ),
  },
  {
    id: "videos-and-ai",
    title: "Your videos and AI",
    body: (
      <>
        <p>
          To produce your micro ads, your video and its audio are sent to the
          AI providers named above, which process them and return the results
          to us. We do not use your videos to train our own AI models.
        </p>
        <p>
          If your video shows other people, you are responsible for having the
          right to use their image and voice. We process that footage only to
          produce your micro ads.
        </p>
      </>
    ),
  },
  {
    id: "where-it-is-processed",
    title: "Where your data is processed",
    body: (
      <p>
        Some of the companies we use are based outside the United Kingdom,
        including in the United States. When personal data leaves the UK, we
        rely on safeguards recognised by UK law, such as adequacy regulations
        or approved contract terms for international transfers.
      </p>
    ),
  },
  {
    id: "cookies",
    title: "Cookies and browser storage",
    body: (
      <>
        <p>
          We use a small number of cookies that are strictly necessary: they
          keep you signed in. We also keep your display preferences and the
          state of your workspace in your browser&apos;s own storage.
        </p>
        <p>
          We do not use advertising cookies or analytics cookies. If that
          changes, we will update this policy and ask for your consent where
          the law requires it.
        </p>
      </>
    ),
  },
  {
    id: "how-long-we-keep-it",
    title: "How long we keep it",
    body: (
      <>
        <Facts
          rows={[
            ["Account details", "For as long as your account is open."],
            [
              "Uploads and micro ads",
              "For as long as your account is open, so you can download them again, or until you ask us to delete them.",
            ],
            ["Product feedback", "For as long as your account is open."],
            ["Waitlist details", "Until AdMultiply opens to you or you unsubscribe."],
            ["Payment records", "For as long as tax and accounting law requires."],
          ]}
        />
        <p>
          When you ask us to delete your account, we delete your account
          details and your content within one month, apart from anything the
          law requires us to keep.
        </p>
      </>
    ),
  },
  {
    id: "your-rights",
    title: "Your rights",
    body: (
      <>
        <p>Under UK data protection law you can ask us to:</p>
        <Rules
          items={[
            "give you a copy of your personal data",
            "correct anything that is wrong",
            "delete your data",
            "stop or limit how we use it",
            "send your data to you or to another service in a usable format",
          ]}
        />
        <p>
          You can also object to how we use your data, and withdraw any
          consent you have given. To use any of these rights, write to{" "}
          <Mail to={COMPANY.privacy} />. We will reply within one month.
        </p>
        <p>
          If you are unhappy with how we have handled your data, you can
          complain to the Information Commissioner&apos;s Office at
          ico.org.uk. We would appreciate the chance to put things right
          first.
        </p>
      </>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <p>
        Data is encrypted in transit between your browser and our service. No
        online service can promise perfect security, but if a breach puts your
        data at risk we will tell you and the regulator, as the law requires.
      </p>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <p>
        AdMultiply is for businesses and is not intended for anyone under 18.
        We do not knowingly collect data from children.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        We will update this policy when what we do with data changes. The date
        at the top shows the latest version, and if a change is significant we
        will email you.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <Facts
        rows={[
          ["Privacy questions and requests", <Mail key="privacy" to={COMPANY.privacy} />],
          [
            "Subscriptions, cancellations and refunds",
            <Mail key="support" to={COMPANY.support} />,
          ],
          ["Everything else", <Mail key="hello" to={COMPANY.hello} />],
        ]}
      />
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalPage
      path="/privacy"
      title="Privacy Policy"
      updated="16 December 2026"
      intro={
        <p>
          This policy explains what personal data AdMultiply collects, why,
          who it is shared with, and the rights you have over it.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
