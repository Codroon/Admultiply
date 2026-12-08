import type { ReactNode } from "react";

/* What the top of Home looks like: one calm line to the customer by name,
   what the product does in a sentence, and where they are in it.

   Everything it says is handed to it, so the landing page can show the same
   lines without an account behind them. The step line goes in as its child. */
export function HomeHeadView({
  greeting,
  userName,
  started,
  children,
}: {
  greeting: string;
  userName: string;
  /** They have uploaded before, so the line under the name changes. */
  started: boolean;
  children: ReactNode;
}) {
  return (
    <header className="flex flex-col items-center pt-2 text-center sm:pt-6">
      <h1 className="headline">
        {greeting}, <span className="text-brand-500">{userName}</span>
      </h1>
      <p className="mt-3 max-w-lg text-[15px] text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
        {started
          ? "Your winning creatives are multiplying."
          : "Turn one winning ad into three repurposed micro ads"}
      </p>
      <div className="mt-6 max-w-full overflow-x-auto pb-1">{children}</div>
    </header>
  );
}
