/* Who runs AdMultiply and how to reach them. One place, so the three legal
   pages and the footer always show the same details.

   The last three are empty on purpose. If AdMultiply trades as a limited
   company, UK law wants its registered name, its company number and its
   registered office shown on the website. They are the client's to supply
   and nothing is guessed here. Fill them in and they appear on the Terms
   page and in the footer with no other change. */
export const COMPANY = {
  name: "AdMultiply",
  site: "admultiply.io",
  country: "United Kingdom",
  /* Subscriptions, cancellations and refunds. The address the Refund and
     Cancellation Policy gives. */
  support: "support@admultiply.io",
  hello: "hello@admultiply.io",
  privacy: "privacy@admultiply.io",
  legalName: "",
  companyNumber: "",
  registeredOffice: "",
};

/* The legal pages by their full names, as the footer lists them and as each
   page links to the other two. */
export const LEGAL_PAGES = [
  {
    href: "/terms",
    label: "Terms of Service",
    note: "The rules for using AdMultiply.",
  },
  {
    href: "/privacy",
    label: "Privacy Policy",
    note: "What we collect, why, and who receives it.",
  },
  {
    href: "/refund-policy",
    label: "Refund and Cancellation Policy",
    note: "Billing, cancelling and refunds.",
  },
];
