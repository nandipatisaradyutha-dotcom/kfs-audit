import { useState } from "react";
import {
  AlertCircle,
  BookmarkCheck,
  Check,
  Copy,
  Loader2,
  MessageSquareText,
  RotateCcw,
} from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import { fillTemplate } from "../lib/format.ts";
import type { Explanation, Language } from "../types.ts";

interface ExplanationCardProps {
  language: Language;
  explanation: Explanation | null;
  explanationLanguage: Language | null;
  isLoading: boolean;
  error: string | null;
  onExplain: () => void;
}

const LANGUAGE_NATIVE_LABELS: Record<Language, string> = {
  en: "English",
  hi: "हिन्दी",
  te: "తెలుగు",
};

export function ExplanationCard({
  language,
  explanation,
  explanationLanguage,
  isLoading,
  error,
  onExplain,
}: ExplanationCardProps) {
  const t = getMessages(language);
  const [checkedQuestions, setCheckedQuestions] = useState<
    Record<number, boolean>
  >({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const toggleQuestion = (index: number) => {
    setCheckedQuestions((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const copyText = async (key: string, value: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const helper = document.createElement("textarea");
        helper.value = value;
        helper.setAttribute("readonly", "true");
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        document.body.removeChild(helper);
      }
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      // Clipboard blocked in restricted context; silently skip
    }
  };

  const buttonLabel =
    language === "en"
      ? t.explain.button
      : fillTemplate(t.explain.buttonLanguage, {
          language: LANGUAGE_NATIVE_LABELS[language],
        });

  const languageChangedAfterFetch =
    explanation !== null &&
    explanationLanguage !== null &&
    explanationLanguage !== language;

  return (
    <section
      aria-labelledby="explain-heading"
      className="sheet-surface rounded-2xl border border-[var(--border)] p-4 sm:p-6"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3
            id="explain-heading"
            className="break-words text-lg font-bold text-[var(--ink)]"
          >
            {t.explain.heading}
          </h3>
          <p className="mt-1 break-words text-sm leading-relaxed text-[var(--ink-muted)]">
            {t.explain.subheading}
          </p>
        </div>

        <button
          type="button"
          onClick={onExplain}
          disabled={isLoading}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-2.5 text-center text-sm font-bold leading-snug text-white transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-65 sm:w-auto sm:shrink-0"
        >
          {isLoading ? (
            <>
              <Loader2
                aria-hidden="true"
                className="h-4 w-4 shrink-0 animate-spin"
              />
              <span className="break-words">{t.explain.loading}</span>
            </>
          ) : (
            <>
              <MessageSquareText
                aria-hidden="true"
                className="h-4 w-4 shrink-0"
              />
              <span className="break-words">{buttonLabel}</span>
            </>
          )}
        </button>
      </div>

      {languageChangedAfterFetch && (
        <p className="mt-3 break-words rounded-lg bg-[var(--marigold-soft)] px-3 py-2 text-xs font-semibold leading-relaxed text-[var(--ink)]">
          {t.explain.refreshNote}
        </p>
      )}

      {error && (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-4 flex flex-col gap-3 rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2 text-sm font-semibold leading-snug text-[var(--danger-ink)]">
            <AlertCircle
              aria-hidden="true"
              className="mt-0.5 h-5 w-5 shrink-0"
            />
            <span className="break-words">{error}</span>
          </div>
          <button
            type="button"
            onClick={onExplain}
            disabled={isLoading}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--danger)] px-4 py-2 text-center text-sm font-semibold leading-snug text-white transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            <RotateCcw aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>{t.errors.tryAgain}</span>
          </button>
        </div>
      )}

      {explanation && (
        <div
          aria-live="polite"
          className="reveal-fade mt-5 space-y-5 border-t border-[var(--border)] pt-5"
        >
          {explanation.saved && (
            <p className="inline-flex items-start gap-2 text-sm font-semibold leading-snug text-[var(--primary-link)]">
              <BookmarkCheck
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="break-words">{t.verdict.savedNote}</span>
            </p>
          )}

          <p className="break-words text-base leading-relaxed text-[var(--ink)]">
            {explanation.summary}
          </p>

          {(explanation.looks_fair.length > 0 ||
            explanation.worth_checking.length > 0) && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {explanation.looks_fair.length > 0 && (
                <div className="rounded-xl bg-[var(--safe-soft)] p-4">
                  <h4 className="break-words text-sm font-bold text-[var(--safe-ink)]">
                    {t.explain.looksFair}
                  </h4>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-[var(--ink)]">
                    {explanation.looks_fair.map((item, idx) => (
                      <li key={idx} className="break-words">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {explanation.worth_checking.length > 0 && (
                <div className="rounded-xl bg-[var(--marigold-soft)] p-4">
                  <h4 className="break-words text-sm font-bold text-[var(--marigold-ink)]">
                    {t.explain.worthChecking}
                  </h4>
                  <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-[var(--ink)]">
                    {explanation.worth_checking.map((item, idx) => (
                      <li key={idx} className="break-words">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {explanation.questions_for_lender.length > 0 && (
            <div className="space-y-3 border-t border-[var(--border)] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h4 className="break-words text-sm font-bold text-[var(--ink)]">
                    {t.explain.questionsHeading}
                  </h4>
                  <p className="break-words text-xs leading-relaxed text-[var(--ink-muted)]">
                    {t.explain.questionsHint}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      "all",
                      explanation.questions_for_lender
                        .map((q, i) => `${i + 1}. ${q}`)
                        .join("\n"),
                    )
                  }
                  className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs font-semibold leading-snug text-[var(--ink)] transition-colors hover:bg-[var(--primary-soft)]"
                >
                  {copiedKey === "all" ? (
                    <>
                      <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span>{t.explain.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                      <span>{t.explain.copyAll}</span>
                    </>
                  )}
                </button>
              </div>

              <ul className="space-y-2">
                {explanation.questions_for_lender.map((question, idx) => {
                  const isChecked = Boolean(checkedQuestions[idx]);
                  const key = `q-${idx}`;
                  return (
                    <li
                      key={idx}
                      className={`flex flex-col gap-2 rounded-xl border p-3 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                        isChecked
                          ? "border-[var(--border)] bg-[var(--surface-subtle)]"
                          : "border-[var(--border)] bg-[var(--surface)]"
                      }`}
                    >
                      <label className="flex min-h-11 flex-1 cursor-pointer items-start gap-3">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleQuestion(idx)}
                          className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-[var(--primary)]"
                        />
                        <span
                          className={`break-words text-sm leading-relaxed ${
                            isChecked
                              ? "text-[var(--ink-muted)] line-through"
                              : "text-[var(--ink)]"
                          }`}
                        >
                          {question}
                        </span>
                      </label>

                      <button
                        type="button"
                        onClick={() => void copyText(key, question)}
                        aria-label={`${t.explain.copyOne} ${idx + 1}`}
                        className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 self-end rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-semibold leading-snug text-[var(--ink)] transition-colors hover:bg-[var(--primary-soft)] sm:self-center"
                      >
                        {copiedKey === key ? (
                          <>
                            <Check
                              aria-hidden="true"
                              className="h-3.5 w-3.5 shrink-0"
                            />
                            <span>{t.explain.copied}</span>
                          </>
                        ) : (
                          <>
                            <Copy
                              aria-hidden="true"
                              className="h-3.5 w-3.5 shrink-0"
                            />
                            <span>{t.explain.copyOne}</span>
                          </>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
