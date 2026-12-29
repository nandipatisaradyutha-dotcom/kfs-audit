import type { RefObject } from "react";
import {
  AlertTriangle,
  BookmarkCheck,
  Scissors,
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
  onTryBargain?: () => void;
}

export function VerdictCard({
  language,
  audit,
  cardRef,
  headingRef,
  onTryBargain,
}: VerdictCardProps) {
  const t = getMessages(language);
  const { verdict, terms, masked_items: maskedItems, saved } = audit;

  const isFair = verdict === "FAIR";
  const isRedFlag = verdict === "RED_FLAG";

  const bandClass = isFair
    ? "verdict-band-fair text-white"
    : isRedFlag
      ? "verdict-band-danger text-white"
      : "verdict-band-check text-white";

  const iconTileClass = isFair
    ? "border-[var(--safe-ink)]/40 bg-[var(--safe)]/25 text-[var(--safe-ink)]"
    : isRedFlag
      ? "border-[var(--danger-ink)]/40 bg-[var(--danger)]/25 text-[var(--danger-ink)]"
      : "border-[var(--marigold-ink)]/40 bg-[var(--marigold)]/20 text-[var(--marigold-ink)]";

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
      className="sheet-surface scroll-mt-24 rounded-[20px] border border-[var(--border)] sm:scroll-mt-28"
    >
      <div
        className={`overflow-hidden ${saved || maskedItems > 0 || onTryBargain ? "rounded-t-[19px]" : "rounded-[19px]"} ${bandClass}`}
      >
        <div className="opacity-35">
          <GuillocheBand tone="onColor" />
        </div>
        <div className="flex flex-col gap-3 px-5 pb-6 pt-2 lg:px-8 lg:pb-8">
          <div className="flex flex-wrap items-center gap-3.5">
            <span
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] border ${iconTileClass}`}
            >
              <Icon aria-hidden="true" className="h-7 w-7" />
            </span>
            <div className="min-w-0 flex-1">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="font-display verdict-title break-words text-white outline-none"
              >
                {t.verdict[verdict]}
              </h1>
              <p className="mt-1 break-words text-sm font-medium leading-snug text-[#E2E2E6]">
                {lenderName} · {docKind}
              </p>
            </div>
          </div>

          <p className="max-w-2xl break-words text-base leading-[1.6] text-[#F1F1F3]">
            {t.verdict.summary[verdict]}
          </p>
        </div>
      </div>

      {(saved || maskedItems > 0 || onTryBargain) && (
        <div className="flex flex-col gap-3 rounded-b-[19px] border-t border-[var(--border)]/60 bg-[var(--surface)]/75 px-5 py-4 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-6 lg:px-8">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6">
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
                <Shield
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]"
                />
                <span className="tabular-nums break-words">{maskedText}</span>
              </p>
            )}
          </div>
          {onTryBargain && (
            <button
              type="button"
              onClick={onTryBargain}
              className="btn-luxury btn-luxury-secondary inline-flex min-h-11 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[12px] px-4 py-2 text-sm font-semibold leading-snug sm:w-auto"
            >
              <Scissors aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span className="break-words">{t.bargain.tryBargain}</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
