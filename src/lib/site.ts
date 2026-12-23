/* Where the landing page lives: the homepage, since launch. Before that the
   homepage was the waitlist and this was "/preview".

   The nav and footer are shared with the pricing page, so their links to
   sections of the landing go through this rather than a bare "#faq", which
   would point at nothing on any other page. */
export const LANDING = "/";

/* Picking a paid plan on a public page means signing up and then paying. The
   sign up finishes on the plan grid in Billing rather than the upload screen,
   so the plan they chose is one click away. A visitor who is already signed
   in is sent straight there by middleware.ts. */
export const signupFor = (price: number) =>
  price === 0 ? "/signup" : "/signup?next=/dashboard/billing";
