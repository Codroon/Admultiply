import { notFound } from "next/navigation";
import { CheckoutView } from "@/components/dashboard/checkout-view";
import { publicKey } from "@/lib/billing";
import { PLANS } from "@/lib/plans";

/* Paying for a plan. The plan is part of the address and not a question mark
   after it, so it survives signing up or logging in on the way here. */
export default async function CheckoutPage({ params }: { params: Promise<{ plan: string }> }) {
  const { plan } = await params;
  const chosen = PLANS.find((p) => p.id === plan && p.price > 0);
  if (!chosen) notFound();
  return <CheckoutView key={chosen.id} plan={chosen} publicKey={publicKey()} />;
}
