/* Ask one of our own billing routes for an address on Stripe, and go there.

   Returns a sentence when it could not, and never returns when it could,
   because by then the browser is leaving the page. Used by the plans screen
   (checkout) and by Subscription (Stripe's billing portal). */

export const UNREACHABLE = "We couldn't reach AdMultiply. Check your connection and try again.";

export const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function goToStripe(path: string, body?: unknown): Promise<string> {
  try {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    const answer = await res.json().catch(() => null);
    if (!res.ok || !answer?.url) {
      return answer?.error ?? "We could not open that. Please try again.";
    }
    window.location.assign(answer.url as string);
    // Hold the button in its busy state until the page actually changes.
    await wait(10000);
    return "";
  } catch {
    return UNREACHABLE;
  }
}
