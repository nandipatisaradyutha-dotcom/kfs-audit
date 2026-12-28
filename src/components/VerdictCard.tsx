import type { RefObject } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  Shield,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import { fillTemplate, formatDocumentKind } from "../lib/format.ts";
import type { AuditResult, Language } from "../types.ts";
import { GuillocheBand } from "./GuillocheBand.tsx";

interface VerdictCardProps {
  language: Language;
  audit: AuditResult;
  cardRef: RefObject<HTMLElement | null>;
  headingRef: RefObject<HTMLHeadingElement | null>;
}

export function VerdictCard({
  language,
  audit,
  cardRef,
  headingRef,
}: VerdictCardProps) {
  const t = getMessages(language);
  const { verdict, terms, masked_items: maskedItems, saved } = audit;

  const isFair = verdict === "FAIR";
  const isRedFlag = verdict === "RED_FLAG";

  const bandClass = isFair
    ? "bg-[var(--safe)] text-white"
    : isRedFlag
      ? "bg-[var(--danger)] text-white"
      : "bg-[var(--marigold)] text-[#241B4B]";

  const Icon = isFair
    ? ShieldCheck
    : isRedFlag
      ? ShieldAlert
      : AlertTriangle;

  const lenderName = terms.lender_name || t.verdict.unknownLender;
  const docKind = formatDocumentKind(terms.document_kind, language);

  const maskedText =
    maskedItems === 1
      ? fillTemplate(t.verdict.maskedNote, { count: maskedItems })
      : fillTemplate(t.verdict.maskedNotePlural, { count: maskedItems });

  return (
    <section
      ref={cardRef}
      aria-live="polite"
      className="sheet-surface scroll-mt-20 overflow-hidden rounded-2xl border border-[var(--border)] sm:scroll-mt-24"
    >
      <div className={bandClass}>
        <GuillocheBand tone={isFair || isRedFlag ? "onColor" : "onMarigold"} />
        <div className="flex flex-col gap-3 px-4 pb-5 pt-2 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-black/10">
              <Icon aria-hidden="true" className="h-7 w-7" />
            </span>
            <div className="min-w-0 flex-1">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="break-words text-2xl font-bold leading-snug outline-none sm:text-3xl"
              >
                {t.verdict[verdict]}
              </h1>
              <p className="mt-0.5 break-words text-sm font-semibold leading-snug opacity-95">
                {lenderName} · {docKind}
              </p>
            </div>
          </div>

          <p className="max-w-2xl break-words text-sm leading-relaxed sm:text-base">
            {t.verdict.summary[verdict]}
          </p>
        </div>
      </div>

      {(saved || maskedItems > 0) && (
        <div className="flex flex-col gap-2 bg-[var(--surface)] px-4 py-3 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:px-6">
          {saved && (
            <p className="inline-flex items-start gap-2 font-semibold leading-snug text-[var(--primary-link)]">
              <BookmarkCheck
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="break-words">{t.verdict.savedNote}</span>
            </p>
          )}
          {maskedItems > 0 && (
            <p className="inline-flex items-start gap-2 leading-snug text-[var(--ink-muted)]">
              <Shield aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="tabular-nums break-words">{maskedText}</span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
