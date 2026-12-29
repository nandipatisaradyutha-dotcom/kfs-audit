import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Info,
  ShieldAlert,
} from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import {
  formatFindingExplanation,
  formatFindingMessage,
} from "../lib/format.ts";
import type { Finding, Language, Severity } from "../types.ts";

interface FindingsListProps {
  language: Language;
  findings: Finding[];
}

type FilterOption = "all" | Severity;

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

export function FindingsList({ language, findings }: FindingsListProps) {
  const t = getMessages(language);
  const [filter, setFilter] = useState<FilterOption>("all");
  const [expandedIndex, setExpandedIndex] = useState<number | null>(0);

  const sorted = useMemo(
    () =>
      [...findings].sort(
        (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
      ),
    [findings],
  );

  const counts = useMemo(() => {
    const result = { all: sorted.length, critical: 0, warning: 0, info: 0 };
    for (const item of sorted) {
      result[item.severity] += 1;
    }
    return result;
  }, [sorted]);

  const visible = useMemo(
    () =>
      filter === "all"
        ? sorted
        : sorted.filter((item) => item.severity === filter),
    [sorted, filter],
  );

  const filterButtons: Array<{ key: FilterOption; label: string }> = [
    { key: "all", label: t.findings.filterAll },
    { key: "critical", label: t.findings.filterCritical },
    { key: "warning", label: t.findings.filterWarning },
    { key: "info", label: t.findings.filterInfo },
  ];

  return (
    <section
      aria-labelledby="findings-heading"
      className="soft-surface rounded-[20px] border border-[var(--border)] p-5 lg:p-8"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between lg:flex-nowrap">
        <h2
          id="findings-heading"
          className="font-display card-title break-words text-[var(--ink)] sm:shrink-0 sm:whitespace-nowrap"
        >
          {t.findings.heading}
        </h2>

        <div
          role="group"
          aria-label={t.findings.heading}
          className="flex flex-wrap gap-2 lg:shrink-0 lg:flex-nowrap lg:justify-end"
        >
          {filterButtons.map((btn) => {
            const isActive = filter === btn.key;
            return (
              <button
                key={btn.key}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setFilter(btn.key);
                  setExpandedIndex(0);
                }}
                className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-2 text-left text-[13px] font-semibold leading-snug ${
                  isActive
                    ? "border-[#D9BF8C] bg-[#2B2518] text-[#E8D3A8]"
                    : "chip-luxury border-[var(--border-strong)]/60 bg-[var(--surface)]/75 text-[var(--ink)]"
                }`}
              >
                <span className="break-words">{btn.label}</span>
                <span className="tabular-nums shrink-0">
                  ({counts[btn.key]})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="mt-4 rounded-[12px] bg-[var(--surface-subtle)] p-4 text-sm text-[var(--ink-muted)]">
          {t.findings.emptyFilter}
        </p>
      ) : (
        <ul className="mt-4">
          {visible.map((finding, index) => {
            const isExpanded = expandedIndex === index;
            const message = formatFindingMessage(
              finding.code,
              finding.params,
              language,
            );
            const detail = formatFindingExplanation(finding.code, language);

            const Icon =
              finding.severity === "critical"
                ? ShieldAlert
                : finding.severity === "warning"
                  ? AlertTriangle
                  : Info;

            const toneClass =
              finding.severity === "critical"
                ? "text-[var(--danger-ink)] border border-[var(--danger)]/60 bg-black/25"
                : finding.severity === "warning"
                  ? "text-[var(--marigold-ink)] border border-[var(--marigold)]/60 bg-black/25"
                  : "text-[var(--primary)] border border-[var(--border-strong)]/70 bg-black/25";

            return (
              <li key={`${finding.code}-${index}`} className="hairline-item-b py-3.5">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => setExpandedIndex(isExpanded ? null : index)}
                  className="flex min-h-12 w-full cursor-pointer items-start justify-between gap-2.5 rounded-[12px] px-1.5 py-1.5 text-left transition-colors hover:bg-[var(--surface-subtle)]/70 sm:gap-3 sm:px-2"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:gap-3">
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] ${toneClass}`}
                    >
                      <Icon aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="block break-words text-[13px] font-semibold text-[var(--ink-muted)]">
                        {t.findings.severity[finding.severity]}
                      </span>
                      <span className="mt-0.5 block break-words text-sm font-semibold leading-snug text-[var(--ink)]">
                        {message}
                      </span>
                    </div>
                  </div>
                  <span className="mt-1 shrink-0 text-[var(--primary)]">
                    {isExpanded ? (
                      <ChevronUp aria-hidden="true" className="h-5 w-5" />
                    ) : (
                      <ChevronDown aria-hidden="true" className="h-5 w-5" />
                    )}
                  </span>
                </button>

                {isExpanded && detail && (
                  <div className="reveal-fade ml-0 mr-0 mt-2 rounded-[12px] bg-[var(--surface-subtle)]/80 p-3.5 text-sm leading-relaxed text-[var(--ink-muted)] sm:ml-11 sm:mr-2">
                    <span className="font-semibold text-[var(--ink)]">
                      {t.findings.showDetails}:{" "}
                    </span>
                    <span className="break-words">{detail}</span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="hairline-divider mt-4 break-words pt-3 text-[13px] font-medium leading-relaxed text-[var(--ink-muted)]">
        {t.verdict.rulesNote}
      </p>
    </section>
  );
}
