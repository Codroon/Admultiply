import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { AdminShell } from "@/components/admin/shell";
import { isAuthConfigured } from "@/lib/supabase/env";
import { currentAccount } from "@/lib/supabase/account";
import { loadAdminSnapshot } from "@/lib/admin-data";

/* Staff only.
 *
 * These pages show every customer's jobs, spend and billing, so the guard
 * sits here, next to the data, as well as in the proxy. The proxy only sends
 * the signed out to log in; this is the check that counts.
 *
 * A visitor without the role gets a 404, not a 403. There is no reason to
 * confirm to a stranger that an admin area exists at this address.
 *
 * Promote someone by hand, once, in the Supabase SQL editor:
 *   update public.profiles set role = 'admin' where email = 'you@example.com';
 *
 * Every page load reads the data fresh (src/lib/admin-data.ts). Nothing is
 * cached between staff or between visits.
 */
export const metadata: Metadata = {
  title: "Admin, AdMultiply",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Running locally with no Supabase there are no accounts and no data, and
  // the pages say so. In production it is guarded either way: an unset
  // environment variable must never be the thing standing between a
  // stranger and every customer's billing.
  const openDemo = !isAuthConfigured && process.env.NODE_ENV !== "production";
  const account = openDemo ? null : await currentAccount();
  if (!openDemo && account?.role !== "admin") notFound();

  // On its own address (admin.admultiply.io) the pages live at the root, and
  // the customer site is the same address without "admin.".
  const host = ((await headers()).get("host") ?? "").split(":")[0].toLowerCase();
  const adminHost = (process.env.ADMIN_HOST ?? "").trim().toLowerCase();
  const onAdminHost = adminHost !== "" && host === adminHost;
  const base = onAdminHost ? "" : "/admin";
  const customerSite = onAdminHost ? `https://${adminHost.replace(/^admin\./, "")}` : "";

  const snapshot = await loadAdminSnapshot({
    id: account?.id ?? "",
    name: account?.name || "Staff",
    email: account?.email ?? "",
  });

  return (
    <AdminShell snapshot={snapshot} base={base} customerSite={customerSite}>
      {children}
    </AdminShell>
  );
}
