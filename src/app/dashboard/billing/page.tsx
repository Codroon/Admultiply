import { redirect } from "next/navigation";

/* Billing & Plan used to be one page here. It is now two things: the plans,
   which open over whatever page is showing, and Subscription in Settings.

   The address stays because links to it exist outside the dashboard: the
   pricing page sends a new customer here after signing up for a paid plan,
   and a checkout started before this change returns here. Both land on
   Subscription. Anything Stripe attached to the address is carried along;
   without it the visit is someone looking for the plans, so they open. */
export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const checkout = (await searchParams).checkout;
  const outcome = Array.isArray(checkout) ? checkout[0] : checkout;
  redirect(
    outcome === "success" || outcome === "cancelled"
      ? `/dashboard/settings/subscription?checkout=${outcome}`
      : "/dashboard/settings/subscription?plans=1"
  );
}
