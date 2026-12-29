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
  const gapX = baselineWidth + 2;
  const gapWidth = hasGap ? Math.max(2, trueAprWidth - baselineWidth - 2) : 0;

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
      className="sheet-surface rounded-[20px] border border-[var(--border)] p-5 lg:p-8"
    >
      <div className="flex flex-col gap-1.5">
        <h2
          id="true-cost-heading"
          className="font-display card-title break-words text-[var(--ink)]"
        >
          {t.trueCost.heading}
        </h2>
        <p className="break-words text-sm leading-relaxed text-[var(--ink-muted)]">
          {t.trueCost.subheading}
        </p>
      </div>

      {/* 1. Shared-scale rate comparison */}
      <div className="hairline-divider-diamond mt-5 space-y-3 pt-5">
        <h3 className="break-words text-sm font-bold text-[var(--ink)]">
          {t.trueCost.rateSectionTitle}
        </h3>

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

            <div className="rounded-[12px] bg-[var(--surface-subtle)]/80 p-4 sm:p-5">
              {/* Headline comparison above bars */}
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                {baselineValue !== null && (
                  <p className="tabular-nums break-words text-sm font-medium text-[var(--ink-muted)]">
                    {fillTemplate(
                      baselineIsApr
                        ? t.trueCost.statedLabel
                        : t.trueCost.statedInterestOnly,
                      { value: formatPercent(baselineValue, t) },
                    )}
                  </p>
                )}
                <p className="tabular-nums break-words text-[28px] font-bold leading-tight text-[#D9BF8C] sm:text-[32px]">
                  {fillTemplate(t.trueCost.trueLabel, {
                    value: formatPercent(trueApr, t),
                  })}
                </p>
              </div>

              <svg
                viewBox={`0 0 ${SVG_WIDTH} ${baselineValue !== null ? 52 : 24}`}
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
                      y="4"
                      width={BAR_MAX_X}
                      height="14"
                      rx="7"
                      fill="var(--surface-muted)"
                    />
                    <rect
                      x="0"
                      y="4"
                      width={baselineWidth}
                      height="14"
                      rx="7"
                      fill="#D9BF8C"
                      className="reveal-bar"
                    />
                  </>
                )}

                <rect
                  x="0"
                  y={baselineValue !== null ? 30 : 5}
                  width={BAR_MAX_X}
                  height="14"
                  rx="7"
                  fill="var(--surface-muted)"
                />
                <rect
                  x="0"
                  y={baselineValue !== null ? 30 : 5}
                  width={hasGap ? baselineWidth : trueAprWidth}
                  height="14"
                  rx="7"
                  fill={hasGap ? "#D9BF8C" : trueBarFill}
                  className="reveal-bar"
                />
                {hasGap && (
                  <rect
                    x={gapX}
                    y={30}
                    width={gapWidth}
                    height="14"
                    rx="7"
                    fill={trueBarFill}
                    className="reveal-bar-delay"
                  />
                )}
              </svg>

              {baselineValue !== null && (
                <div className="mt-3 flex flex-wrap items-baseline justify-end gap-2">
                  <span
                    className={`tabular-nums break-words text-[13px] font-semibold ${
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
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {baselineValue !== null && (
                <button
                  type="button"
                  aria-pressed={activeRate === "stated"}
                  onClick={() => toggleRate("stated")}
                  className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-2 text-left text-[13px] font-semibold leading-snug ${
                    activeRate === "stated"
                      ? "border-[#D9BF8C] bg-[#2B2518] text-[#E8D3A8]"
                      : "chip-luxury border-[var(--border-strong)]/60 bg-[var(--surface)]/80 text-[var(--ink)]"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#D9BF8C]"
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
                className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-2 text-left text-[13px] font-semibold leading-snug ${
                  activeRate === "trueApr"
                    ? "border-[#D9BF8C] bg-[#2B2518] text-[#E8D3A8]"
                    : "chip-luxury border-[var(--border-strong)]/60 bg-[var(--surface)]/80 text-[var(--ink)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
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
                  className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-2 text-left text-[13px] font-semibold leading-snug ${
                    activeRate === "gap"
                      ? "border-[#D9BF8C] bg-[#2B2518] text-[#E8D3A8]"
                      : "chip-luxury border-[var(--border-strong)]/60 bg-[var(--surface)]/80 text-[var(--ink)]"
                  }`}
                >
                  <Info
                    aria-hidden="true"
                    className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]"
                  />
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
                className="reveal-fade rounded-[12px] border border-[var(--border)] bg-[var(--primary-soft)] p-3.5 text-sm leading-relaxed text-[var(--ink)]"
              >
                {rateHelpText}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Where your money goes */}
      <div className="hairline-divider-diamond mt-6 space-y-3 pt-5">
        <h3 className="break-words text-sm font-bold text-[var(--ink)]">
          {t.trueCost.moneySectionTitle}
        </h3>

        {!hasMoneyChart ? (
          <div className="rounded-xl bg-[var(--surface-subtle)] p-4 text-sm leading-relaxed text-[var(--ink-muted)]">
            {t.trueCost.moneyMissing}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-[12px] bg-[var(--surface-subtle)]/80 p-4 sm:p-5">
              <p className="tabular-nums mb-3 break-words text-sm font-semibold leading-snug text-[var(--ink)]">
                {fillTemplate(t.trueCost.loanSplitSummary, {
                  principal: formatInr(principal, t),
                  net: formatInr(net, t),
                  fees: formatInr(fees, t),
                })}
              </p>

              <svg
                viewBox={`0 0 ${SVG_WIDTH} 52`}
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
                  y="4"
                  width={BAR_MAX_X}
                  height="14"
                  rx="7"
                  fill="var(--surface-muted)"
                />
                <rect
                  x="0"
                  y="4"
                  width={receivedWidth}
                  height="14"
                  rx="7"
                  fill="#D9BF8C"
                  className="reveal-bar"
                />
                {fees > 0 && (
                  <rect
                    x={receivedWidth + 2}
                    y="4"
                    width={Math.max(4, feesWidth - 2)}
                    height="14"
                    rx="7"
                    fill="#9E7D44"
                    className="reveal-bar-delay"
                  />
                )}

                <rect
                  x="0"
                  y="30"
                  width={BAR_MAX_X}
                  height="14"
                  rx="7"
                  fill="var(--surface-muted)"
                />
                <rect
                  x="0"
                  y="30"
                  width={repaidWidth}
                  height="14"
                  rx="7"
                  fill={trueBarFill}
                  className="reveal-bar-delay"
                />
              </svg>

              <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="tabular-nums break-words font-semibold leading-snug text-[var(--ink)]">
                  {fillTemplate(t.trueCost.totalRepaidSummary, {
                    total: formatInr(repaid, t),
                    cost: formatInr(cost, t),
                  })}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                aria-pressed={activeMoney === "received"}
                onClick={() => toggleMoney("received")}
                className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-2 text-left text-[13px] font-semibold leading-snug ${
                  activeMoney === "received"
                    ? "border-[#D9BF8C] bg-[#2B2518] text-[#E8D3A8]"
                    : "chip-luxury border-[var(--border-strong)]/60 bg-[var(--surface)]/80 text-[var(--ink)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#D9BF8C]"
                />
                <span className="tabular-nums break-words">
                  {t.trueCost.segmentReceived}: {formatInr(net, t)}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={activeMoney === "fees"}
                onClick={() => toggleMoney("fees")}
                className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-2 text-left text-[13px] font-semibold leading-snug ${
                  activeMoney === "fees"
                    ? "border-[#D9BF8C] bg-[#2B2518] text-[#E8D3A8]"
                    : "chip-luxury border-[var(--border-strong)]/60 bg-[var(--surface)]/80 text-[var(--ink)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-[#9E7D44]"
                />
                <span className="tabular-nums break-words">
                  {t.trueCost.segmentFees}: {formatInr(fees, t)}
                </span>
              </button>

              <button
                type="button"
                aria-pressed={activeMoney === "repaid"}
                onClick={() => toggleMoney("repaid")}
                className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-2 text-left text-[13px] font-semibold leading-snug ${
                  activeMoney === "repaid"
                    ? "border-[#D9BF8C] bg-[#2B2518] text-[#E8D3A8]"
                    : "chip-luxury border-[var(--border-strong)]/60 bg-[var(--surface)]/80 text-[var(--ink)]"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                    verdict === "RED_FLAG"
                      ? "bg-[var(--danger)]"
                      : verdict === "FAIR"
                        ? "bg-[var(--safe)]"
                        : "bg-[var(--marigold)]"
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
                className="reveal-fade rounded-[12px] border border-[var(--border)] bg-[var(--primary-soft)] p-3.5 text-sm leading-relaxed text-[var(--ink)]"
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
