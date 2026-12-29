import { useState } from "react";
import { HelpCircle } from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import { fillTemplate, formatInr, formatPercent } from "../lib/format.ts";
import type { AuditResult, Language } from "../types.ts";

interface KeyNumbersGridProps {
  language: Language;
  audit: AuditResult;
}

type GlossaryKey = "apr" | "emi" | "tenure" | "effectiveRate";

export function KeyNumbersGrid({ language, audit }: KeyNumbersGridProps) {
  const t = getMessages(language);
  const [openGlossary, setOpenGlossary] = useState<GlossaryKey | null>(null);
  const { numbers, terms } = audit;

  const toggleGlossary = (key: GlossaryKey) => {
    setOpenGlossary((prev) => (prev === key ? null : key));
  };

  const items: Array<{
    id: string;
    label: string;
    value: string;
    note?: string;
    glossaryKey?: GlossaryKey;
    emphasize?: boolean;
  }> = [
    {
      id: "trueApr",
      label: t.numbers.trueApr,
      value: formatPercent(numbers.true_apr_percent, t),
      glossaryKey: "apr",
      emphasize: true,
    },
    {
      id: "effectiveRate",
      label: t.numbers.effectiveRate,
      value: formatPercent(numbers.effective_annual_rate_percent, t),
      glossaryKey: "effectiveRate",
    },
    {
      id: "netDisbursed",
      label: t.numbers.netDisbursed,
      value: formatInr(numbers.net_disbursed, t),
      emphasize: true,
    },
    {
      id: "totalRepayment",
      label: t.numbers.totalRepayment,
      value: formatInr(numbers.total_repayment, t),
    },
    {
      id: "totalCost",
      label: t.numbers.totalCost,
      value: formatInr(numbers.total_cost, t),
    },
    {
      id: "upfrontFees",
      label: t.numbers.upfrontFees,
      value: formatInr(numbers.upfront_fees, t),
    },
    {
      id: "emi",
      label: t.numbers.emi,
      value: formatInr(numbers.emi_used, t),
      note: numbers.emi_was_calculated ? t.numbers.emiCalculatedTag : undefined,
      glossaryKey: "emi",
    },
    {
      id: "tenure",
      label: t.numbers.tenure,
      value:
        terms.tenure_months !== null
          ? fillTemplate(t.numbers.tenureValue, { months: terms.tenure_months })
          : t.numbers.notAvailable,
      glossaryKey: "tenure",
    },
  ];

  const [featuredItem, ...restItems] = items;
  const isFeaturedGlossaryOpen =
    featuredItem.glossaryKey !== undefined &&
    openGlossary === featuredItem.glossaryKey;

  return (
    <section
      aria-labelledby="key-numbers-heading"
      className="soft-surface rounded-[20px] border border-[var(--border)] p-5 lg:p-8"
    >
      <h2
        id="key-numbers-heading"
        className="font-display card-title break-words text-[var(--ink)]"
      >
        {t.numbers.heading}
      </h2>

      <ul role="list" className="mt-5 space-y-0">
        <li className="hairline-item-b pb-5">
          <div className="flex flex-col gap-1.5">
            <span className="block break-words text-sm font-medium leading-snug text-[var(--ink-muted)]">
              {featuredItem.label}
            </span>
            <div className="tabular-nums text-[40px] font-bold leading-none tracking-tight text-[#D9BF8C]">
              {featuredItem.value}
            </div>
          </div>

          {featuredItem.glossaryKey && (
            <div className="mt-2">
              <button
                type="button"
                aria-expanded={isFeaturedGlossaryOpen}
                onClick={() => toggleGlossary(featuredItem.glossaryKey!)}
                className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 text-left text-[13px] font-semibold leading-snug text-[var(--primary-link)] underline-offset-4 hover:underline"
              >
                <HelpCircle
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0"
                />
                <span className="break-words">
                  {isFeaturedGlossaryOpen ? t.glossary.close : t.glossary.button}
                </span>
              </button>

              {isFeaturedGlossaryOpen && (
                <div className="reveal-fade mt-1.5 rounded-[12px] bg-[var(--surface-subtle)] p-3.5 text-[13px] leading-relaxed text-[var(--ink)]">
                  <p className="break-words font-semibold">
                    {t.glossary[featuredItem.glossaryKey].title}
                  </p>
                  <p className="mt-1 break-words text-[var(--ink-muted)]">
                    {t.glossary[featuredItem.glossaryKey].body}
                  </p>
                </div>
              )}
            </div>
          )}
        </li>

        {restItems.map((item) => {
          const isGlossaryOpen =
            item.glossaryKey !== undefined && openGlossary === item.glossaryKey;

          return (
            <li key={item.id} className="hairline-item-b py-3.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <div className="min-w-0 flex-1 basis-[140px]">
                  <span className="block break-words text-sm font-medium leading-snug text-[var(--ink-muted)]">
                    {item.label}
                  </span>
                  {item.note && (
                    <span className="mt-0.5 block break-words text-[13px] font-semibold leading-snug text-[var(--primary-link)]">
                      {item.note}
                    </span>
                  )}
                </div>
                <div
                  className={`tabular-nums shrink-0 text-right font-semibold text-[var(--ink)] ${
                    item.emphasize ? "text-lg" : "text-base"
                  }`}
                >
                  {item.value}
                </div>
              </div>

              {item.glossaryKey && (
                <div className="mt-0.5">
                  <button
                    type="button"
                    aria-expanded={isGlossaryOpen}
                    onClick={() => toggleGlossary(item.glossaryKey!)}
                    className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 text-left text-[13px] font-semibold leading-snug text-[var(--primary-link)] underline-offset-4 hover:underline"
                  >
                    <HelpCircle
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0"
                    />
                    <span className="break-words">
                      {isGlossaryOpen ? t.glossary.close : t.glossary.button}
                    </span>
                  </button>

                  {isGlossaryOpen && (
                    <div className="reveal-fade mt-1.5 rounded-[12px] bg-[var(--surface-subtle)] p-3.5 text-[13px] leading-relaxed text-[var(--ink)]">
                      <p className="break-words font-semibold">
                        {t.glossary[item.glossaryKey].title}
                      </p>
                      <p className="mt-1 break-words text-[var(--ink-muted)]">
                        {t.glossary[item.glossaryKey].body}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
