/**
 * Interactive Bargain mode card: lets the borrower lower or waive upfront fees,
 * recalculates true APR locally via server/audit.ts & server/apr.ts, and builds
 * a ready message to share with the lender.
 */

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { Check, Copy, MessageCircle, RotateCcw, Scissors } from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import {
  buildBargainMessage,
  buildWhatsAppUrl,
  canShowBargainMode,
  clampFeeAmount,
  computeBargainResult,
  extractBargainFees,
  initialFeeAmounts,
  snapFeeSliderValue,
} from "../lib/bargain.ts";
import { fillTemplate, formatInr, formatPercent } from "../lib/format.ts";
import type { AuditResult, Language } from "../types.ts";

interface BargainCardProps {
  language: Language;
  audit: AuditResult;
}

const BAR_WIDTH = 400;
const COUNT_DURATION_MS = 360;
const ANNOUNCE_DEBOUNCE_MS = 700;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

export function BargainCard({ language, audit }: BargainCardProps) {
  const t = getMessages(language);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gridPatternId = `${uid}-bargain-grid`;
  const messageId = `${uid}-bargain-message`;
  const hintId = `${uid}-bargain-hint`;

  const visible = canShowBargainMode(audit);

  const fees = useMemo(
    () =>
      extractBargainFees(audit.terms, {
        processingFee: t.bargain.processingFee,
        insurance: t.bargain.insurance,
      }),
    [audit.terms, t.bargain.processingFee, t.bargain.insurance],
  );

  const [amounts, setAmounts] = useState<Record<string, number>>(() =>
    initialFeeAmounts(fees),
  );
  const previousNonZeroRef = useRef<Record<string, number>>({});
  const [displayedApr, setDisplayedApr] = useState<number>(
    audit.numbers.true_apr_percent ?? 0,
  );
  const displayedAprRef = useRef<number>(audit.numbers.true_apr_percent ?? 0);
  const rafRef = useRef<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const hasInteractedRef = useRef(false);

  const result = useMemo(
    () => computeBargainResult(audit, fees, amounts),
    [audit, fees, amounts],
  );

  const targetApr = result.newApr ?? result.originalApr;

  // Smoothly count the displayed APR toward the new value unless reduced motion is preferred
  useEffect(() => {
    if (!visible) return;

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    const from = displayedAprRef.current;
    if (prefersReducedMotion() || Math.abs(targetApr - from) < 0.005) {
      displayedAprRef.current = targetApr;
      setDisplayedApr(targetApr);
      return;
    }

    let startedAt: number | null = null;
    const step = (timestamp: number) => {
      if (startedAt === null) {
        startedAt = timestamp;
      }
      const fraction = Math.min(
        (timestamp - startedAt) / COUNT_DURATION_MS,
        1,
      );
      const eased = 1 - Math.pow(1 - fraction, 3);
      const nextValue = from + (targetApr - from) * eased;
      displayedAprRef.current = nextValue;
      setDisplayedApr(nextValue);

      if (fraction < 1) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        displayedAprRef.current = targetApr;
        setDisplayedApr(targetApr);
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [targetApr, visible]);

  // Announce the settled APR politely after the user pauses for 700 ms
  useEffect(() => {
    if (!visible || !hasInteractedRef.current) return;

    const timer = window.setTimeout(() => {
      const base = `${t.bargain.newTrueApr}: ${formatPercent(targetApr, t)}. ${fillTemplate(
        t.bargain.youSave,
        { amount: formatInr(result.savings, t) },
      )}.`;
      const extra = result.allWaived
        ? ` ${fillTemplate(t.bargain.allWaivedNote, {
            apr: formatPercent(targetApr, t),
          })}`
        : "";
      setAnnouncement(`${base}${extra}`);
    }, ANNOUNCE_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [targetApr, result.savings, result.allWaived, visible, t]);

  if (!visible) {
    return null;
  }

  const principal = audit.terms.principal ?? 0;
  const messageText = buildBargainMessage({
    language,
    principal,
    oldApr: result.originalApr,
    newApr: targetApr,
    changedFees: result.changedFees,
    messages: t,
  });
  const whatsAppHref = messageText ? buildWhatsAppUrl(messageText) : "";

  const barRatio =
    result.originalApr > 0
      ? Math.min(Math.max(targetApr / result.originalApr, 0), 1)
      : 0;
  const filledBarWidth =
    barRatio > 0 ? Math.max(4, Math.min(BAR_WIDTH, barRatio * BAR_WIDTH)) : 0;

  const updateFee = (id: string, maxAmount: number, nextValue: number) => {
    hasInteractedRef.current = true;
    const clamped = clampFeeAmount(nextValue, maxAmount);
    if (clamped > 0) {
      previousNonZeroRef.current[id] = clamped;
    }
    setAmounts((prev) => ({
      ...prev,
      [id]: clamped,
    }));
  };

  const toggleWaive = (id: string, originalAmount: number) => {
    hasInteractedRef.current = true;
    const current = clampFeeAmount(amounts[id] ?? originalAmount, originalAmount);
    if (current > 0) {
      previousNonZeroRef.current[id] = current;
      setAmounts((prev) => ({ ...prev, [id]: 0 }));
    } else {
      const restore = clampFeeAmount(
        previousNonZeroRef.current[id] ?? originalAmount,
        originalAmount,
      );
      setAmounts((prev) => ({
        ...prev,
        [id]: restore > 0 ? restore : originalAmount,
      }));
    }
  };

  const handleWaiveAll = () => {
    hasInteractedRef.current = true;
    const next: Record<string, number> = {};
    for (const fee of fees) {
      const current = clampFeeAmount(
        amounts[fee.id] ?? fee.originalAmount,
        fee.originalAmount,
      );
      if (current > 0) {
        previousNonZeroRef.current[fee.id] = current;
      }
      next[fee.id] = 0;
    }
    setAmounts(next);
  };

  const handleReset = () => {
    hasInteractedRef.current = true;
    setAmounts(initialFeeAmounts(fees));
  };

  const handleCopyMessage = async () => {
    if (!messageText) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(messageText);
      } else {
        const helper = document.createElement("textarea");
        helper.value = messageText;
        helper.setAttribute("readonly", "true");
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        document.body.removeChild(helper);
      }
      setCopied(true);
      window.setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      // Clipboard blocked in restricted context; silently skip
    }
  };

  const wasAprText = fillTemplate(t.bargain.wasApr, {
    apr: formatPercent(result.originalApr, t),
  });
  const receiveText = fillTemplate(t.bargain.youReceive, {
    amount: formatInr(result.netDisbursed, t),
  });
  const saveText = fillTemplate(t.bargain.youSave, {
    amount: formatInr(result.savings, t),
  });
  const allWaivedText = fillTemplate(t.bargain.allWaivedNote, {
    apr: formatPercent(targetApr, t),
  });

  return (
    <section
      id="bargain-card"
      aria-labelledby="bargain-heading"
      className="sheet-surface scroll-mt-24 rounded-[20px] border border-[var(--border)] p-5 sm:scroll-mt-28 lg:p-8"
    >
      <div className="flex flex-col gap-1.5">
        <h2
          id="bargain-heading"
          tabIndex={-1}
          className="font-display card-title break-words text-[var(--ink)] outline-none"
        >
          {t.bargain.heading}
        </h2>
        <p className="break-words text-sm leading-relaxed text-[var(--ink-muted)]">
          {t.bargain.subheading}
        </p>
      </div>

      {/* Main split: banknote APR panel (first & sticky on phones only across fee rows) + fee sliders */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:mt-6 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Sticky APR Result Panel on matte black surface with fine gold border */}
        <div className="sticky top-16 z-20 sm:top-[76px] lg:static lg:col-span-6">
          <div className="relative rounded-[16px] border border-[#9A8559]/60 bg-[#0E0E0F] p-3.5 text-white shadow-[0_14px_34px_-12px_rgba(0,0,0,0.68)] sm:p-5 lg:p-7">
            {/* Subtle Loan Lens truth-layer grid backdrop */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[16px]"
            >
              <svg className="h-full w-full select-none">
                <defs>
                  <pattern
                    id={gridPatternId}
                    width="24"
                    height="24"
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 24 0 L 0 0 0 24"
                      fill="none"
                      stroke="rgba(217,191,140,0.12)"
                      strokeWidth="1"
                    />
                  </pattern>
                </defs>
                <rect width="100%" height="100%" fill={`url(#${gridPatternId})`} />
              </svg>
            </div>

            <div className="relative z-10 flex flex-col gap-1.5 sm:gap-2 lg:gap-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <span className="break-words text-[13px] font-semibold tracking-wide text-white/90 sm:text-sm">
                  {t.bargain.newTrueApr}
                </span>
                <span className="tabular-nums whitespace-nowrap text-[13px] font-medium text-white/80 sm:text-sm">
                  {wasAprText}
                </span>
              </div>

              <div className="tabular-nums text-4xl font-bold leading-none tracking-tight text-[#D9BF8C] sm:text-5xl lg:text-7xl">
                {formatPercent(displayedApr, t)}
              </div>

              {/* Full-width horizontal APR comparison bar (SVG attributes only, zero inline styles) */}
              <div className="h-3.5 w-full overflow-hidden rounded-full bg-[#34332F] lg:h-4">
                <svg
                  viewBox={`0 0 ${BAR_WIDTH} 16`}
                  preserveAspectRatio="none"
                  className="block h-full w-full"
                  role="img"
                  aria-label={`${t.bargain.newTrueApr}: ${formatPercent(targetApr, t)}, ${wasAprText}`}
                >
                  {filledBarWidth > 0 && (
                    <rect
                      x="0"
                      y="0"
                      width={filledBarWidth}
                      height="16"
                      rx="8"
                      fill="#D9BF8C"
                    />
                  )}
                </svg>
              </div>

              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[13px] font-semibold sm:text-sm lg:text-base">
                <span className="tabular-nums break-words text-white">
                  {receiveText}
                </span>
                <span className="tabular-nums break-words font-bold text-[#D9BF8C]">
                  {saveText}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Fee rows on the plain surface (sticky panel detaches cleanly at the end of these rows) */}
        <div className="min-w-0 lg:col-span-6">
          <ul
            role="list"
            className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)]/80 px-4"
          >
            {fees.map((fee) => {
              const sliderId = `${uid}-fee-${fee.id}`;
              const current = clampFeeAmount(
                amounts[fee.id] ?? fee.originalAmount,
                fee.originalAmount,
              );
              const isWaived = current === 0;
              const currentInrText = formatInr(current, t);

              return (
                <li key={fee.id} className="hairline-item-b py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                    <div className="min-w-0 flex-1 basis-[150px]">
                      <label
                        htmlFor={sliderId}
                        className="block break-words text-sm font-semibold leading-snug text-[var(--ink)]"
                      >
                        {fee.name}
                      </label>
                      <span className="tabular-nums mt-0.5 block text-sm font-medium text-[var(--ink-muted)]">
                        {currentInrText}
                      </span>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isWaived}
                      onClick={() => toggleWaive(fee.id, fee.originalAmount)}
                      className={`inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-[12px] border px-3.5 py-2 text-[13px] font-semibold leading-none sm:text-sm ${
                        isWaived
                          ? "border-[#D9BF8C] bg-[#2B2518] text-[#E8D3A8]"
                          : "chip-luxury border-[var(--border-strong)]/65 bg-[var(--surface-subtle)] text-[var(--ink)]"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          isWaived
                            ? "border-[#D9BF8C] bg-[#D9BF8C] text-[#14110A]"
                            : "border-[var(--border-strong)] bg-[var(--surface)]"
                        }`}
                      >
                        {isWaived && <Check className="h-3 w-3" />}
                      </span>
                      <span>{t.bargain.waive}</span>
                    </button>
                  </div>

                  <div className="mt-1">
                    <input
                      id={sliderId}
                      type="range"
                      min={0}
                      max={fee.originalAmount}
                      step={fee.step}
                      value={current}
                      aria-valuetext={currentInrText}
                      onChange={(e: ChangeEvent<HTMLInputElement>) =>
                        updateFee(
                          fee.id,
                          fee.originalAmount,
                          snapFeeSliderValue(
                            Number(e.target.value),
                            fee.originalAmount,
                            fee.step,
                          ),
                        )
                      }
                      className="lens-slider"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {/* Outside the sticky grid so the APR panel never covers these controls on phones */}
      <div className="mt-4 lg:grid lg:grid-cols-12 lg:gap-6">
        <div className="hidden lg:col-span-6 lg:block" />
        <div className="min-w-0 space-y-3 lg:col-span-6">
          {result.allWaived && (
            <p className="break-words rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3 text-sm leading-relaxed text-[var(--ink)]">
              {allWaivedText}
            </p>
          )}

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleWaiveAll}
              disabled={result.allWaived}
              className="btn-luxury btn-luxury-secondary inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[12px] px-4 py-2.5 text-sm font-semibold leading-snug disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Scissors aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t.bargain.waiveAll}</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              disabled={!result.hasChanges}
              className="btn-luxury btn-luxury-secondary inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[12px] px-4 py-2.5 text-sm font-semibold leading-snug disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RotateCcw aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t.bargain.reset}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Ready message to the lender */}
      <div className="hairline-divider-diamond mt-6 space-y-3 pt-5">
        <div className="flex flex-col gap-1">
          <label
            htmlFor={messageId}
            className="break-words text-sm font-semibold text-[var(--ink)] sm:text-base"
          >
            {t.bargain.messageHeading}
          </label>
          {!result.hasChanges && (
            <p
              id={hintId}
              className="break-words text-[13px] leading-relaxed text-[var(--ink-muted)] sm:text-sm"
            >
              {t.bargain.messageHint}
            </p>
          )}
        </div>

        <textarea
          id={messageId}
          readOnly
          rows={Math.max(4, result.changedFees.length + 3)}
          value={messageText}
          aria-describedby={!result.hasChanges ? hintId : undefined}
          placeholder={t.bargain.messageHint}
          className="w-full rounded-[12px] border border-[var(--border-strong)]/75 bg-[var(--surface-subtle)]/80 p-4 text-base leading-[1.6] text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
        />

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopyMessage()}
            disabled={!result.hasChanges}
            className="btn-luxury btn-luxury-secondary inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[12px] px-4 py-2.5 text-sm font-semibold leading-snug disabled:cursor-not-allowed disabled:opacity-50"
          >
            {copied ? (
              <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
            ) : (
              <Copy aria-hidden="true" className="h-4 w-4 shrink-0" />
            )}
            <span>{copied ? t.bargain.copied : t.bargain.copyMessage}</span>
          </button>

          {result.hasChanges ? (
            <a
              href={whatsAppHref}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-luxury btn-luxury-secondary inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[12px] px-4 py-2.5 text-sm font-semibold leading-snug"
            >
              <MessageCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t.bargain.shareWhatsApp}</span>
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="inline-flex min-h-11 cursor-not-allowed items-center justify-center gap-2 rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-2.5 text-sm font-semibold leading-snug text-[var(--ink-muted)] opacity-60"
            >
              <MessageCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{t.bargain.shareWhatsApp}</span>
            </button>
          )}
        </div>

        <p className="break-words text-[13px] leading-relaxed text-[var(--ink-muted)]">
          {t.bargain.note}
        </p>
      </div>

      {/* Debounced polite live region announcing settled APR changes */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </section>
  );
}
