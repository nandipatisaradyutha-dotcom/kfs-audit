import { getMessages, type Messages } from "../i18n/index.ts";
import type { Language } from "../types.ts";

const INR_INTEGER = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

const INR_DECIMAL = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Formats rupee amounts using Indian digit grouping, e.g. ₹3,00,000.
 */
export function formatInr(
  value: number | null | undefined,
  messages: Messages = getMessages("en"),
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return messages.numbers.notAvailable;
  }
  const hasCents = Math.abs(value - Math.round(value)) >= 0.005;
  return `₹${(hasCents ? INR_DECIMAL : INR_INTEGER).format(value)}`;
}

/**
 * Formats percentage values to 2 decimal places, e.g. 12.20%.
 */
export function formatPercent(
  value: number | null | undefined,
  messages: Messages = getMessages("en"),
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return messages.numbers.notAvailable;
  }
  return `${value.toFixed(2)}%`;
}

/**
 * Interpolates {key} placeholders inside translation templates.
 */
export function fillTemplate(
  template: string,
  params: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) =>
    key in params ? String(params[key]) : `{${key}}`,
  );
}

/**
 * Converts server-formatted comma numbers into Indian rupee grouping and translates field names.
 */
export function localizeFindingParams(
  code: string,
  params: Record<string, string>,
  language: Language = "en",
): Record<string, string> {
  const messages = getMessages(language);
  const result: Record<string, string> = { ...params };

  if (code === "MISSING_FIELD" && result.field) {
    const fieldMap = messages.findings.fields as Record<string, string>;
    result.field = fieldMap[result.field] ?? result.field.replaceAll("_", " ");
  }

  for (const rupeeKey of ["fees", "amount", "emi", "implied"]) {
    if (result[rupeeKey]) {
      const parsed = Number(result[rupeeKey].replace(/,/g, ""));
      if (Number.isFinite(parsed)) {
        result[rupeeKey] = INR_INTEGER.format(Math.round(parsed));
      }
    }
  }

  return result;
}

export function formatFindingMessage(
  code: string,
  params: Record<string, string>,
  language: Language = "en",
): string {
  const messages = getMessages(language).findings.messages as Record<
    string,
    string
  >;
  const template = messages[code] ?? code;
  return fillTemplate(template, localizeFindingParams(code, params, language));
}

export function formatFindingExplanation(
  code: string,
  language: Language = "en",
): string {
  const details = getMessages(language).findings.explanations as Record<
    string,
    string
  >;
  return details[code] ?? "";
}

export interface ErrorMessageStrings {
  aiTimeout: string;
  aiRateLimit: string;
  aiBusy: string;
  rateLimited: string;
  generic: string;
}

/**
 * Maps server error codes to localized messages without leaking internal codes.
 */
export function mapApiErrorCode(
  code: string | undefined,
  serverDetail: string | undefined,
  strings: ErrorMessageStrings,
): string {
  if (code === "ai_timeout") return strings.aiTimeout;
  if (code === "ai_rate_limited") return strings.aiRateLimit;
  if (code === "ai_busy") return strings.aiBusy;
  if (code === "ai_unavailable") return strings.generic;
  if (code === "rate_limited") return strings.rateLimited;
  if (typeof serverDetail === "string" && serverDetail.trim().length > 0) {
    return serverDetail;
  }
  return strings.generic;
}

/**
 * Translates known document_kind values and falls back to unknownDoc for missing/"other".
 */
export function formatDocumentKind(
  kind: string | null | undefined,
  language: Language = "en",
): string {
  const verdictStrings = getMessages(language).verdict;
  const trimmed = typeof kind === "string" ? kind.trim() : "";
  if (!trimmed) {
    return verdictStrings.unknownDoc;
  }
  const normalized = trimmed.toLowerCase();
  if (normalized === "kfs") return verdictStrings.docKinds.kfs;
  if (normalized === "sanction letter") {
    return verdictStrings.docKinds.sanctionLetter;
  }
  if (normalized === "loan app offer") {
    return verdictStrings.docKinds.loanAppOffer;
  }
  if (normalized === "other") return verdictStrings.unknownDoc;
  return trimmed;
}

/**
 * Drops empty assistant turns, trims each message to 2000 chars, and keeps the last 20.
 */
export function buildCoachRequestMessages(
  priorTurns: ReadonlyArray<{ role: "user" | "assistant"; text: string }>,
  nextUserText: string,
): Array<{ role: "user" | "assistant"; text: string }> {
  return [
    ...priorTurns.filter(
      (message) =>
        message.role !== "assistant" || message.text.trim().length > 0,
    ),
    { role: "user" as const, text: nextUserText },
  ]
    .map((message) => ({ role: message.role, text: message.text.slice(0, 2000) }))
    .slice(-20);
}

/**
 * Returns true when text, trimmed and with CRLF normalised to LF,
 * matches any provided built-in sample text.
 */
export function isMatchingSampleText(
  text: string,
  sampleTexts: ReadonlyArray<string>,
): boolean {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (normalized.length === 0) return false;
  return sampleTexts.some(
    (sample) =>
      sample.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim() === normalized,
  );
}
