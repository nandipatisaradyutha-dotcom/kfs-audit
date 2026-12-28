/**
 * Abstract fine-line geometric wave band inspired by banknote guilloché engraving.
 * Purely decorative geometric lines; no bank, RBI, currency, or government emblem.
 */

interface GuillocheBandProps {
  tone?: "violet" | "onColor" | "onMarigold";
  className?: string;
}

export function GuillocheBand({
  tone = "violet",
  className = "",
}: GuillocheBandProps) {
  const strokeClass =
    tone === "onColor"
      ? "text-[var(--pattern-line-light)]"
      : tone === "onMarigold"
        ? "text-[var(--pattern-line-ink)]"
        : "text-[var(--pattern-line)]";

  return (
    <div
      aria-hidden="true"
      className={`h-5 w-full overflow-hidden select-none ${strokeClass} ${className}`}
    >
      <svg
        viewBox="0 0 720 24"
        preserveAspectRatio="none"
        className="block h-full w-full"
        fill="none"
      >
        <path
          d="M0 12 Q30 2 60 12 T120 12 T180 12 T240 12 T300 12 T360 12 T420 12 T480 12 T540 12 T600 12 T660 12 T720 12"
          stroke="currentColor"
          strokeWidth="1"
        />
        <path
          d="M0 12 Q30 22 60 12 T120 12 T180 12 T240 12 T300 12 T360 12 T420 12 T480 12 T540 12 T600 12 T660 12 T720 12"
          stroke="currentColor"
          strokeWidth="1"
        />
        <path
          d="M0 6 Q45 18 90 6 T180 6 T270 6 T360 6 T450 6 T540 6 T630 6 T720 6"
          stroke="currentColor"
          strokeWidth="0.75"
        />
        <path
          d="M0 18 Q45 6 90 18 T180 18 T270 18 T360 18 T450 18 T540 18 T630 18 T720 18"
          stroke="currentColor"
          strokeWidth="0.75"
        />
      </svg>
    </div>
  );
}
