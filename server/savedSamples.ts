/**
 * Reads optional pre-saved Gemini results for built-in samples from saved-samples.json.
 * Returns empty records cleanly when the file is empty or absent.
 */

import fs from "node:fs";
import path from "node:path";
import type { SampleKey } from "./samples.ts";
import type { Explanation, LoanTerms } from "./schemas.ts";

export interface SavedSampleEntry {
  terms?: LoanTerms;
  explanation_en?: Explanation;
}

export type SavedSamplesStore = Partial<Record<SampleKey, SavedSampleEntry>>;

const DEFAULT_PATH = path.resolve(process.cwd(), "saved-samples.json");

export function isSampleKey(value: unknown): value is SampleKey {
  return value === "fair" || value === "check" || value === "red_flag";
}

export function loadSavedSamples(filePath = DEFAULT_PATH): SavedSamplesStore {
  try {
    if (!fs.existsSync(filePath)) {
      return {};
    }
    const raw = fs.readFileSync(filePath, "utf-8").trim();
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    return parsed as SavedSamplesStore;
  } catch {
    return {};
  }
}
