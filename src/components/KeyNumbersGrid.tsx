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

  return (
    <section
      aria-labelledby="key-numbers-heading"
      className="soft-surface rounded-2xl border border-[var(--border)] p-4 sm:p-6"
    >
      <h3
        id="key-numbers-heading"
        className="break-words text-lg font-bold text-[var(--ink)]"
      >
        {t.numbers.heading}
      </h3>

      <ul role="list" className="mt-4 grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
        {items.map((item) => {
          const isGlossaryOpen =
            item.glossaryKey !== undefined && openGlossary === item.glossaryKey;

          return (
            <li
              key={item.id}
              className="border-b border-[var(--border)] py-3 last:border-b-0 sm:[&:nth-last-child(2)]:border-b-0"
            >
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <div className="min-w-0 flex-1 basis-[140px]">
                  <span className="block break-words text-sm font-semibold leading-snug text-[var(--ink-muted)]">
                    {item.label}
                  </span>
                  {item.note && (
                    <span className="mt-0.5 block break-words text-xs font-semibold leading-snug text-[var(--primary-link)]">
                      {item.note}
                    </span>
                  )}
                </div>
                <div
                  className={`tabular-nums shrink-0 text-right font-bold text-[var(--ink)] ${
                    item.emphasize ? "text-xl" : "text-base"
                  }`}
                >
                  {item.value}
                </div>
              </div>

              {item.glossaryKey && (
                <div className="mt-1">
                  <button
                    type="button"
                    aria-expanded={isGlossaryOpen}
                    onClick={() => toggleGlossary(item.glossaryKey!)}
                    className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 text-left text-xs font-semibold leading-snug text-[var(--primary-link)] underline-offset-4 hover:underline"
                  >
                    <HelpCircle
                      aria-hidden="true"
                      className="h-3.5 w-3.5 shrink-0"
                    />
                    <span className="break-words">
                      {isGlossaryOpen ? t.glossary.close : t.glossary.button}
                    </span>
                  </button>

                  {isGlossaryOpen && (
                    <div className="reveal-fade mt-1.5 rounded-lg bg-[var(--surface-subtle)] p-3 text-xs leading-relaxed text-[var(--ink)]">
                      <p className="break-words font-bold">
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
