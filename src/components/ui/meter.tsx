/* How much of something is left, as a thin bar. Used for tokens. The numbers
   are written next to it by whoever places it; the bar alone is never the
   only way to read the amount. */
export function Meter({
  value,
  max,
  label,
  className = "",
}: {
  value: number;
  max: number;
  /** What is being measured, for screen readers. */
  label: string;
  className?: string;
}) {
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      className={`h-1.5 w-full overflow-hidden rounded-full bg-black/[0.08] dark:bg-white/[0.12] ${className}`}
    >
      <div
        className="h-full rounded-full bg-brand-500 transition-[width] duration-500 ease-out"
        style={{ width: `${share * 100}%` }}
      />
    </div>
  );
}
