import type { Metadata } from "next";
import { Facts, LegalPage, Mail, type LegalSection } from "@/components/legal/legal";
import { COMPANY } from "@/lib/company";

export const metadata: Metadata = {
  title: "Refund and Cancellation Policy · AdMultiply",
  description:
    "How AdMultiply subscriptions are billed, how to cancel, and when a payment can be refunded.",
};

/* The client's policy, supplied on 16 December 2026. Sections 2 to 7 are her
   six sections in her words and in her order, and they are not to be
   reworded here: a change to the policy comes from her.

   Two things on this page are ours and not hers. The intro line, and the
   first section, "At a glance", which restates her policy in short, names
   the company, and promises nothing she does not. If the policy changes,
   change that table with it.

   Section 4 of the Terms of Service says the same things in short and links
   here, so the two have to be kept in step. */

const SECTIONS: LegalSection[] = [
  {
    id: "at-a-glance",
    title: "At a glance",
    body: (
      <Facts
        rows={[
          [
            "Billing",
            "In advance. Subscriptions renew automatically at the end of each billing cycle unless cancelled.",
          ],
          [
            "Cancelling",
            "At any time, in your account settings. It takes effect at the end of your current billing period.",
          ],
          ["Refunds", "Payments are non-refundable, except where the law requires otherwise."],
          ["Billing errors", "Contact us. Refund requests are reviewed case by case."],
          ["Contact", <Mail key="mail" to={COMPANY.support} />],
          [
            "Company",
            `${COMPANY.legalName}, company number ${COMPANY.companyNumber}, registered in ${COMPANY.registeredIn}.`,
          ],
        ]}
      />
    ),
  },
  {
    id: "subscription-payments",
    title: "Subscription Payments",
    body: (
      <p>
        AdMultiply operates on a subscription-based model. Subscription fees
        are charged in advance and automatically renew at the end of each
        applicable billing cycle unless cancelled.
      </p>
    ),
  },
  {
    id: "refunds",
    title: "Refunds",
    body: (
      <p>
        Except where required by applicable law, all subscription payments and
        additional token purchases are non-refundable. AdMultiply does not
        provide refunds or credits for partially used subscription periods,
        unused tokens, inactivity or changes of mind.
      </p>
    ),
  },
  {
    id: "subscription-cancellation",
    title: "Subscription Cancellation",
    body: (
      <>
        <p>
          You may cancel your subscription at any time through your account
          settings. Your cancellation will take effect at the end of your
          current billing period, and you will retain access to your paid
          subscription features until that date.
        </p>
        <p>
          Once cancelled, no further subscription payments will be taken
          unless you choose to reactivate your subscription.
        </p>
      </>
    ),
  },
  {
    id: "billing-errors",
    title: "Billing Errors and Technical Issues",
    body: (
      <p>
        If you believe you have been incorrectly charged, charged more than
        once, or have experienced a significant technical issue that has
        prevented you from accessing or using our services, please contact us.
        Refund requests will be reviewed on a case-by-case basis.
      </p>
    ),
  },
  {
    id: "statutory-rights",
    title: "Statutory Rights",
    body: (
      <p>
        Nothing in this policy excludes or limits any rights or remedies
        available to you under applicable law.
      </p>
    ),
  },
  {
    id: "contact-us",
    title: "Contact Us",
    body: (
      <p>
        For any questions regarding subscriptions, cancellations or refunds,
        please contact: <Mail to={COMPANY.support} />
      </p>
    ),
  },
];

export default function RefundPolicyPage() {
  return (
    <LegalPage
      path="/refund-policy"
      title="Refund and Cancellation Policy"
      updated="22 December 2026"
      intro={
        <p>
          AdMultiply subscriptions are provided by {COMPANY.legalName}. This
          policy explains how they are billed, how to cancel, and when a
          payment can be refunded.
        </p>
      }
      sections={SECTIONS}
    />
  );
}
