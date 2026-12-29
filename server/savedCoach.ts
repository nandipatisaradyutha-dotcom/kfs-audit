/**
 * Reads optional pre-saved Gemini coach answers from saved-coach.json.
 * Returns an empty list cleanly when the file is empty, missing, or invalid,
 * and ignores malformed entries.
 */

import fs from "node:fs";
import path from "node:path";
import { audit } from "./audit.ts";
import type { SampleKey } from "./samples.ts";
import { sanitizeAndMaskLoanTerms } from "./sanitize.ts";
import { isSampleKey, type SavedSamplesStore } from "./savedSamples.ts";
import type { AuditResult, ChatMessage, Language } from "./schemas.ts";

export type SavedCoachContext = "general" | SampleKey;
export type CoachMode = "ask" | "roleplay";

export interface SavedCoachEntry {
  context: SavedCoachContext;
  mode: CoachMode;
  language: Language;
  question: string;
  answer: string;
}

const DEFAULT_PATH = path.resolve(process.cwd(), "saved-coach.json");

function isLanguage(value: unknown): value is Language {
  return value === "en" || value === "hi" || value === "te";
}

function isCoachMode(value: unknown): value is CoachMode {
  return value === "ask" || value === "roleplay";
}

function isValidEntry(value: unknown): value is SavedCoachEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const validContext =
    record.context === "general" || isSampleKey(record.context);
  return (
    validContext &&
    isCoachMode(record.mode) &&
    isLanguage(record.language) &&
    typeof record.question === "string" &&
    record.question.trim().length > 0 &&
    typeof record.answer === "string" &&
    record.answer.trim().length > 0
  );
}

export function loadSavedCoach(filePath = DEFAULT_PATH): SavedCoachEntry[] {
  try {
    if (!fs.existsSync(filePath)) {
      return [];
    }
    const raw = fs.readFileSync(filePath, "utf-8").trim();
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const entries: SavedCoachEntry[] = [];
    for (const item of parsed) {
      if (isValidEntry(item)) {
        entries.push({
          context: item.context,
          mode: item.mode,
          language: item.language,
          question: item.question.trim(),
          answer: item.answer,
        });
      }
    }
    return entries;
  } catch {
    return [];
  }
}

export function findSavedCoachAnswer(options: {
  entries: ReadonlyArray<SavedCoachEntry>;
  savedSamples: SavedSamplesStore;
  messages: ReadonlyArray<ChatMessage>;
  mode: CoachMode;
  language: Language;
  sampleKey: SampleKey | null;
  recomputedAudit: AuditResult | null;
}): SavedCoachEntry | null {
  const {
    entries,
    savedSamples,
    messages,
    mode,
    language,
    sampleKey,
    recomputedAudit,
  } = options;

  if (messages.length !== 1 || messages[0].role !== "user") {
    return null;
  }

  const question = messages[0].text.trim();
  if (!question) {
    return null;
  }

  let sampleAudit: AuditResult | null = null;
  if (sampleKey !== null && recomputedAudit !== null) {
    const savedTerms = savedSamples[sampleKey]?.terms;
    if (savedTerms) {
      const { terms: cleanTerms } = sanitizeAndMaskLoanTerms(savedTerms);
      sampleAudit = audit(cleanTerms);
    }
  }

  for (const entry of entries) {
    if (
      entry.mode !== mode ||
      entry.language !== language ||
      entry.question !== question
    ) {
      continue;
    }

    if (entry.context === "general" && recomputedAudit === null) {
      return entry;
    }

    if (
      sampleKey !== null &&
      entry.context === sampleKey &&
      recomputedAudit !== null &&
      sampleAudit !== null &&
      recomputedAudit.terms.principal === sampleAudit.terms.principal &&
      recomputedAudit.terms.tenure_months === sampleAudit.terms.tenure_months &&
      recomputedAudit.numbers.upfront_fees === sampleAudit.numbers.upfront_fees &&
      recomputedAudit.numbers.true_apr_percent ===
        sampleAudit.numbers.true_apr_percent
    ) {
      return entry;
    }
  }

  return null;
}
