/* Who runs AdMultiply and how to reach them. One place, so the three legal
   pages always show the same details.

   `name` is the brand, and it is what the whole site uses. `legalName` is
   the company behind it, taken from its certificate of incorporation (19
   December 2026), and it belongs on the legal pages only. That split is the
   client's decision.

   `registeredOffice` is still empty. The certificate only says the office is
   in England and Wales, and UK law wants the full address on the website.
   Fill it in and it appears on the Terms and Privacy pages with no other
   change. */
export const COMPANY = {
  name: "AdMultiply",
  site: "admultiply.io",
  country: "United Kingdom",
  /* Subscriptions, cancellations and refunds. The address the Refund and
     Cancellation Policy gives. */
  support: "support@admultiply.io",
  hello: "hello@admultiply.io",
  privacy: "privacy@admultiply.io",
  legalName: "AdMultiply Limited",
  companyNumber: "17645341",
  registeredIn: "England and Wales",
  registeredOffice: "",
};

/* The registered details as table rows, for the pages that list them. */
export const REGISTERED_ROWS: [string, string][] = [
  ["Company number", COMPANY.companyNumber],
  ["Registered in", COMPANY.registeredIn],
  ...(COMPANY.registeredOffice
    ? ([["Registered office", COMPANY.registeredOffice]] as [string, string][])
    : []),
];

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
