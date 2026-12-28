import { useState } from "react";
import { Info } from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import { fillTemplate, formatInr, formatPercent } from "../lib/format.ts";
import type { AuditResult, Language } from "../types.ts";

interface TrueCostRevealProps {
  language: Language;
  audit: AuditResult;
}

type RateSegment = "stated" | "trueApr" | "gap" | null;
type MoneySegment = "received" | "fees" | "repaid" | null;

const SVG_WIDTH = 400;
const BAR_MAX_X = 392;

export function TrueCostReveal({ language, audit }: TrueCostRevealProps) {
  const t = getMessages(language);
  const [activeRate, setActiveRate] = useState<RateSegment>(null);
  const [activeMoney, setActiveMoney] = useState<MoneySegment>(null);

  const { terms, numbers, verdict } = audit;
  const trueApr = numbers.true_apr_percent;
  const statedApr = terms.apr_stated_percent;
  const statedInterest = terms.interest_rate_percent;

  const baselineValue =
    statedApr !== null && statedApr !== undefined ? statedApr : statedInterest;
  const baselineIsApr = statedApr !== null && statedApr !== undefined;

  const hasRateChart = trueApr !== null;
  const rateMax = hasRateChart
    ? Math.max(trueApr, baselineValue ?? 0, 1) * 1.12
    : 100;
  const baselineWidth =
    hasRateChart && baselineValue !== null
      ? Math.max(4, Math.min(BAR_MAX_X, (baselineValue / rateMax) * BAR_MAX_X))
      : 0;
  const trueAprWidth = hasRateChart
    ? Math.max(4, Math.min(BAR_MAX_X, (trueApr / rateMax) * BAR_MAX_X))
    : 0;
  const hasGap =
    hasRateChart && baselineValue !== null && trueApr - baselineValue > 1.0;
  const gapX = baselineWidth;
  const gapWidth = hasGap ? Math.max(2, trueAprWidth - baselineWidth) : 0;

  const trueBarFill =
    verdict === "RED_FLAG"
      ? "var(--danger)"
      : verdict === "FAIR"
        ? "var(--safe)"
        : "var(--marigold)";

  const principal = terms.principal;
  const net = numbers.net_disbursed;
  const fees = numbers.upfront_fees;
  const repaid = numbers.total_repayment;
  const cost = numbers.total_cost;

  const hasMoneyChart =
    principal !== null &&
    principal > 0 &&
    net !== null &&
    net >= 0 &&
    repaid !== null &&
    repaid > 0;

  const moneyMax = hasMoneyChart
    ? Math.max(principal, repaid, 1) * 1.06
    : 1;
  const receivedWidth = hasMoneyChart
    ? Math.max(4, Math.min(BAR_MAX_X, (net / moneyMax) * BAR_MAX_X))
    : 0;
  const feesWidth =
    hasMoneyChart && fees > 0
      ? Math.max(
          6,
          Math.min(BAR_MAX_X - receivedWidth, (fees / moneyMax) * BAR_MAX_X),
        )
      : 0;
  const repaidWidth = hasMoneyChart
    ? Math.max(4, Math.min(BAR_MAX_X, (repaid / moneyMax) * BAR_MAX_X))
    : 0;

  const toggleRate = (seg: RateSegment) => {
    setActiveRate((prev) => (prev === seg ? null : seg));
  };

  const toggleMoney = (seg: MoneySegment) => {
    setActiveMoney((prev) => (prev === seg ? null : seg));
  };

  const rateHelpText =
    activeRate === "stated"
      ? baselineIsApr
        ? t.trueCost.rateBarHelp.statedApr
        : t.trueCost.rateBarHelp.statedRate
      : activeRate === "trueApr"
        ? t.trueCost.rateBarHelp.trueApr
        : activeRate === "gap"
          ? t.trueCost.rateBarHelp.gap
          : null;

  const moneyHelpText =
    activeMoney === "received"
      ? t.trueCost.moneyBarHelp.received
      : activeMoney === "fees"
        ? t.trueCost.moneyBarHelp.fees
        : activeMoney === "repaid"
          ? t.trueCost.moneyBarHelp.repaid
          : null;

  return (
    <section
      aria-labelledby="true-cost-heading"
      className="sheet-surface rounded-2xl border border-[var(--border)] p-4 sm:p-6"
    >
      <div className="flex flex-col gap-1">
        <h3
          id="true-cost-heading"
          className="break-words text-lg font-bold text-[var(--ink)] sm:text-xl"
        >
          {t.trueCost.heading}
        </h3>
        <p className="break-words text-sm leading-relaxed text-[var(--ink-muted)]">
          {t.trueCost.subheading}
        </p>
      </div>

      {/* 1. Shared-scale rate comparison */}
      <div className="mt-5 space-y-3 border-t border-[var(--border)] pt-5">
        <h4 className="break-words text-sm font-bold text-[var(--ink)]">
          {t.trueCost.rateSectionTitle}
        </h4>

        {!hasRateChart ? (
          <div className="rounded-xl bg-[var(--surface-subtle)] p-4 text-sm leading-relaxed text-[var(--ink-muted)]">
            {t.trueCost.rateMissingAll}
          </div>
        ) : (
          <div className="space-y-3">
            {!baselineIsApr && (
              <p className="break-words text-sm leading-relaxed text-[var(--ink-muted)]">
                {fillTemplate(t.trueCost.statedAprMissing, {
                  trueApr: formatPercent(trueApr, t),
                })}
              </p>
            )}

            <div className="rounded-xl bg-[var(--surface-subtle)] p-3 sm:p-4">
              {baselineValue !== null && (
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="break-words font-semibold text-[var(--ink)]">
                    {fillTemplate(
                      baselineIsApr
                        ? t.trueCost.statedLabel
                        : t.trueCost.statedInterestOnly,
                      { value: formatPercent(baselineValue, t) },
                    )}
                  </span>
                </div>
              )}

              <svg
                viewBox={`0 0 ${SVG_WIDTH} ${baselineValue !== null ? 76 : 36}`}
                className="block h-auto w-full"
                role="img"
                aria-label={
                  baselineValue !== null
                    ? `${fillTemplate(
                        baselineIsApr
                          ? t.trueCost.statedLabel
                          : t.trueCost.statedInterestOnly,
                        { value: formatPercent(baselineValue, t) },
                      )} vs ${fillTemplate(t.trueCost.trueLabel, {
                        value: formatPercent(trueApr, t),
                      })}`
                    : fillTemplate(t.trueCost.trueLabel, {
                        value: formatPercent(trueApr, t),
                      })
                }
              >
                {baselineValue !== null && (
                  <>
                    <rect
                      x="0"
                      y="2"
                      width={BAR_MAX_X}
                      height="24"
                      rx="6"
                      fill="var(--surface-muted)"
                    />
                    <rect
                      x="0"
                      y="2"
                      width={baselineWidth}
                      height="24"
                      rx="6"
                      fill="var(--primary)"
                      className="reveal-bar"
                    />
                  </>
                )}

                <rect
                  x="0"
                  y={baselineValue !== null ? 42 : 4}
                  width={BAR_MAX_X}
                  height="26"
                  rx="6"
                  fill="var(--surface-muted)"
                />
                <rect
                  x="0"
                  y={baselineValue !== null ? 42 : 4}
                  width={hasGap ? baselineWidth : trueAprWidth}
                  height="26"
                  rx="6"
                  fill={hasGap ? "var(--primary)" : trueBarFill}
                  className="reveal-bar"
                />
                {hasGap && (
                  <rect
                    x={gapX}
                    y={42}
                    width={gapWidth}
                    height="26"
                    rx="4"
                    fill={trueBarFill}
                    className="reveal-bar-delay"
                  />
                )}
              </svg>

              <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="tabular-nums break-words font-bold text-[var(--ink)]">
                  {fillTemplate(t.trueCost.trueLabel, {
                    value: formatPercent(trueApr, t),
                  })}
                </span>
                {baselineValue !== null && (
                  <span
                    className={`tabular-nums break-words text-xs font-bold ${
                      hasGap
                        ? verdict === "RED_FLAG"
                          ? "text-[var(--danger-ink)]"
                          : "text-[var(--marigold-ink)]"
                        : "text-[var(--safe-ink)]"
                    }`}
                  >
                    {hasGap
                      ? fillTemplate(t.trueCost.gapLabel, {
                          gap: (trueApr - baselineValue).toFixed(2),
                        })
                      : fillTemplate(t.trueCost.gapMatchLabel, {
                          gap: Math.abs(trueApr - baselineValue).toFixed(2),
                        })}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {baselineValue !== null && (
                <button
                  type="button"
                  aria-pressed={activeRate === "stated"}
                  onClick={() => toggleRate("stated")}
                  className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold leading-snug transition-colors ${
                    activeRate === "stated"
                      ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--ink)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block h-3 w-3 shrink-0 rounded-sm bg-[var(--primary)]"
                  />
                  <span className="tabular-nums break-words">
                    {fillTemplate(
                      baselineIsApr
                        ? t.trueCost.statedLabel
                        : t.trueCost.statedInterestOnly,
                      { value: formatPercent(baselineValue, t) },
                    )}
                  </span>
                </button>
              )}

              <button
                type="button"
                aria-pressed={activeRate === "trueApr"}
                onClick={() => toggleRate("trueApr")}
                className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold leading-snug transition-colors ${
                  activeRate === "trueApr"
                    ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--ink)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-3 w-3 shrink-0 rounded-sm ${
                    verdict === "RED_FLAG"
                      ? "bg-[var(--danger)]"
                      : verdict === "FAIR"
                        ? "bg-[var(--safe)]"
                        : "bg-[var(--marigold)]"
                  }`}
                />
                <span className="tabular-nums break-words">
                  {fillTemplate(t.trueCost.trueLabel, {
                    value: formatPercent(trueApr, t),
                  })}
                </span>
              </button>

              {hasGap && baselineValue !== null && (
                <button
                  type="button"
                  aria-pressed={activeRate === "gap"}
                  onClick={() => toggleRate("gap")}
                  className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold leading-snug transition-colors ${
                    activeRate === "gap"
                      ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--ink)]"
                      : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                  }`}
                >
                  <Info aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  <span className="tabular-nums break-words">
                    {fillTemplate(t.trueCost.gapLabel, {
                      gap: (trueApr - baselineValue).toFixed(2),
                    })}
                  </span>
                </button>
              )}
            </div>

            {rateHelpText && (
              <div
                aria-live="polite"
                className="reveal-fade rounded-xl border border-[var(--border)] bg-[var(--primary-soft)] p-3.5 text-sm leading-relaxed text-[var(--ink)]"
              >
                {rateHelpText}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Where your money goes */}
      <div className="mt-6 space-y-3 border-t border-[var(--border)] pt-5">
        <h4 className="break-words text-sm font-bold text-[var(--ink)]">
          {t.trueCost.moneySectionTitle}
        </h4>

        {!hasMoneyChart ? (
          <div className="rounded-xl bg-[var(--surface-subtle)] p-4 text-sm leading-relaxed text-[var(--ink-muted)]">
            {t.trueCost.moneyMissing}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl bg-[var(--surface-subtle)] p-3 sm:p-4">
              <p className="tabular-nums mb-2 break-words text-sm font-semibold leading-snug text-[var(--ink)]">
                {fillTemplate(t.trueCost.loanSplitSummary, {
                  principal: formatInr(principal, t),
                  net: formatInr(net, t),
                  fees: formatInr(fees, t),
                })}
              </p>

              <svg
                viewBox={`0 0 ${SVG_WIDTH} 76`}
                className="block h-auto w-full"
                role="img"
                aria-label={`${fillTemplate(t.trueCost.loanSplitSummary, {
                  principal: formatInr(principal, t),
                  net: formatInr(net, t),
                  fees: formatInr(fees, t),
                })}, ${fillTemplate(t.trueCost.totalRepaidSummary, {
                  total: formatInr(repaid, t),
                  cost: formatInr(cost, t),
                })}`}
              >
                <rect
                  x="0"
                  y="2"
                  width={BAR_MAX_X}
                  height="24"
                  rx="6"
                  fill="var(--surface-muted)"
                />
                <rect
                  x="0"
                  y="2"
                  width={receivedWidth}
                  height="24"
                  rx={fees > 0 ? 4 : 6}
                  fill="var(--primary)"
                  className="reveal-bar"
                />
                {fees > 0 && (
                  <rect
                    x={receivedWidth + 2}
                    y="2"
                    width={Math.max(4, feesWidth - 2)}
                    height="24"
                    rx="4"
                    fill="var(--marigold)"
                    className="reveal-bar-delay"
                  />
                )}

                <rect
                  x="0"
                  y="42"
                  width={BAR_MAX_X}
                  height="26"
                  rx="6"
                  fill="var(--surface-muted)"
                />
                <rect
                  x="0"
                  y="42"
                  width={repaidWidth}
                  height="26"
                  rx="6"
                  fill={verdict === "RED_FLAG" ? "var(--danger)" : "var(--ink)"}
                  className="reveal-bar-delay"
                />
              </svg>

              <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="tabular-nums break-words font-bold leading-snug text-[var(--ink)]">
                  {fillTemplate(t.trueCost.totalRepaidSummary, {
                    total: formatInr(repaid, t),
                    cost: formatInr(cost, t),
                  })}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={activeMoney === "received"}
                onClick={() => toggleMoney("received")}
                className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold leading-snug transition-colors ${
                  activeMoney === "received"
                    ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--ink)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-3 w-3 shrink-0 rounded-sm bg-[var(--primary)]"
                />
                <span className="tabular-nums break-words">
                  {t.trueCost.segmentReceived}: {formatInr(net, t)}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={activeMoney === "fees"}
                onClick={() => toggleMoney("fees")}
                className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold leading-snug transition-colors ${
                  activeMoney === "fees"
                    ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--ink)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-3 w-3 shrink-0 rounded-sm bg-[var(--marigold)]"
                />
                <span className="tabular-nums break-words">
                  {t.trueCost.segmentFees}: {formatInr(fees, t)}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={activeMoney === "repaid"}
                onClick={() => toggleMoney("repaid")}
                className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-semibold leading-snug transition-colors ${
                  activeMoney === "repaid"
                    ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--ink)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-3 w-3 shrink-0 rounded-sm ${
                    verdict === "RED_FLAG" ? "bg-[var(--danger)]" : "bg-[var(--ink)]"
                  }`}
                />
                <span className="tabular-nums break-words">
                  {t.trueCost.segmentRepaid}: {formatInr(repaid, t)}
                </span>
              </button>
            </div>

            {moneyHelpText && (
              <div
                aria-live="polite"
                className="reveal-fade rounded-xl border border-[var(--border)] bg-[var(--primary-soft)] p-3.5 text-sm leading-relaxed text-[var(--ink)]"
              >
                {moneyHelpText}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
