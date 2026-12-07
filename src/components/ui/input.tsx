import {
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";

/* The text is 16px on a phone and 14px from tablet up. Below 16px, Safari on
   iPhone zooms the page when a field takes focus and does not zoom back. */
const base =
  "w-full rounded-lg border bg-white px-3 text-base text-[var(--color-ink)] outline-none transition-colors placeholder:text-black/35 read-only:bg-black/[0.03] read-only:text-[var(--color-ink-muted)] disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm dark:bg-white/[0.03] dark:text-white dark:placeholder:text-white/30 dark:read-only:bg-white/[0.02] dark:read-only:text-[var(--color-ink-dark-muted)]";

const calm =
  "border-black/15 hover:border-black/30 focus:border-[var(--color-ink)] focus:ring-2 focus:ring-black/10 dark:border-white/15 dark:hover:border-white/30 dark:focus:border-white dark:focus:ring-white/15";

const wrong =
  "border-red-500 focus:ring-2 focus:ring-red-500/20 dark:border-red-400";

type InputProps = InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid = false, className = "", ...props },
  ref
) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={`h-10 ${base} ${invalid ? wrong : calm} ${className}`}
      {...props}
    />
  );
});

type TextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & { invalid?: boolean };

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid = false, className = "", rows = 4, ...props },
  ref
) {
  return (
    <textarea
      ref={ref}
      rows={rows}
      aria-invalid={invalid || undefined}
      className={`resize-y py-2.5 leading-relaxed ${base} ${invalid ? wrong : calm} ${className}`}
      {...props}
    />
  );
});

/* A label above its field, with one line under it: the error when there is
   one, the hint otherwise. The field is passed as the child and tied to the
   label by `htmlFor`, so clicking the label focuses it. */
export function Field({
  label,
  htmlFor,
  hint,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={htmlFor}
        className="text-[13px] font-medium text-[var(--color-ink)] dark:text-white"
      >
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-[var(--color-ink-muted)] dark:text-[var(--color-ink-dark-muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
