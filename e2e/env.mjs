/* The settings the browser tests build and run the site with: the stand in
   pipeline, and no accounts, so nothing here can reach a real customer, a
   real token or a real bill. Set to nothing rather than left out, because a
   .env.local on a laptop would otherwise fill them in. */
export const TEST_ENV = {
  NEXT_PUBLIC_PIPELINE_URL: "http://localhost:8901",
  NEXT_PUBLIC_SUPABASE_URL: "",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
  STRIPE_SECRET_KEY: "",
  // Made up. e2e/checkout.spec.ts answers in place of Stripe.
  STRIPE_PUBLISHABLE_KEY: "pk_test_stand_in",
  ADMIN_HOST: "",
};
