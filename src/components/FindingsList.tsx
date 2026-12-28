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
      className="soft-surface rounded-2xl border border-[var(--border)] p-4 sm:p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h3
          id="findings-heading"
          className="break-words text-lg font-bold text-[var(--ink)]"
        >
          {t.findings.heading}
        </h3>

        <div
          role="group"
          aria-label={t.findings.heading}
          className="flex flex-wrap gap-1.5"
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
                className={`inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-2 text-left text-xs font-semibold leading-snug transition-colors ${
                  isActive
                    ? "border-[var(--primary)] bg-[var(--primary)] text-white"
                    : "border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--border-strong)]"
                }`}
              >
                <span className="break-words">{btn.label}</span>
                <span className="tabular-nums shrink-0 opacity-85">
                  ({counts[btn.key]})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="mt-4 rounded-xl bg-[var(--surface-subtle)] p-4 text-sm text-[var(--ink-muted)]">
          {t.findings.emptyFilter}
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-[var(--border)]">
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
                ? "text-[var(--danger-ink)] bg-[var(--danger-soft)]"
                : finding.severity === "warning"
                  ? "text-[var(--marigold-ink)] bg-[var(--marigold-soft)]"
                  : "text-[var(--primary-link)] bg-[var(--primary-soft)]";

            return (
              <li key={`${finding.code}-${index}`} className="py-2">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => setExpandedIndex(isExpanded ? null : index)}
                  className="flex min-h-12 w-full cursor-pointer items-start justify-between gap-2.5 rounded-xl px-1.5 py-2 text-left transition-colors hover:bg-[var(--surface-subtle)] sm:gap-3 sm:px-2"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:gap-3">
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${toneClass}`}
                    >
                      <Icon aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <span className="block break-words text-xs font-bold text-[var(--ink-muted)]">
                        {t.findings.severity[finding.severity]}
                      </span>
                      <span className="mt-0.5 block break-words text-sm font-semibold leading-snug text-[var(--ink)]">
                        {message}
                      </span>
                    </div>
                  </div>
                  <span className="mt-1 shrink-0 text-[var(--ink-muted)]">
                    {isExpanded ? (
                      <ChevronUp aria-hidden="true" className="h-5 w-5" />
                    ) : (
                      <ChevronDown aria-hidden="true" className="h-5 w-5" />
                    )}
                  </span>
                </button>

                {isExpanded && detail && (
                  <div className="reveal-fade ml-0 mr-0 mb-2 rounded-xl bg-[var(--surface-subtle)] p-3 text-sm leading-relaxed text-[var(--ink-muted)] sm:ml-11 sm:mr-2">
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

      <p className="mt-4 break-words border-t border-[var(--border)] pt-3 text-xs font-semibold leading-relaxed text-[var(--ink-muted)]">
        {t.verdict.rulesNote}
      </p>
    </section>
  );
}
