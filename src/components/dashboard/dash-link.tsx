import Link from "next/link";
import type { ComponentProps } from "react";

/* A link from one dashboard page to another.

   The pages themselves hold nothing from the server: what they show is
   already in the browser. But they sit under a layout that checks who is
   signed in, which makes each of them a page Next.js will not fetch ahead of
   time, so every press waited for a round trip, 0.7 seconds from Pakistan.
   `prefetch` asks for the page while the link is on screen, and the press
   then has nothing left to wait for. How long a fetched page is kept is
   staleTimes in next.config.ts. */
export function DashLink(props: ComponentProps<typeof Link>) {
  return <Link prefetch {...props} />;
}
