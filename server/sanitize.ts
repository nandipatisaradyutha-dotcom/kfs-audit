/**
 * Sanitizes and validates LoanTerms objects coming from Gemini or HTTP clients.
 * - Masks sensitive identifiers in free-text fields.
 * - Converts negative numeric amounts to null.
 * - Converts tenure_months outside [1, 600] to null.
 */

import { maskLoanTerms } from "./redact.ts";
import type { Charge, LoanTerms } from "./schemas.ts";

function optionalString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function optionalNonNegativeNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

function optionalPositiveNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return value;
}

function optionalBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function optionalTenureMonths(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (rounded < 1 || rounded > 600) return null;
  return rounded;
}

function sanitizeCharges(value: unknown): Charge[] {
  if (!Array.isArray(value)) return [];
  const result: Charge[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const name = optionalString(record.name);
    const amount = optionalNonNegativeNumber(record.amount);
    if (name !== null && amount !== null && amount > 0) {
      result.push({ name, amount });
    }
  }
  return result;
}

export function normalizeLoanTerms(raw: unknown): LoanTerms {
  const input =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  return {
    document_kind: optionalString(input.document_kind),
    lender_name: optionalString(input.lender_name),
    loan_type: optionalString(input.loan_type),
    principal: optionalPositiveNumber(input.principal),
    interest_rate_percent: optionalNonNegativeNumber(
      input.interest_rate_percent,
    ),
    rate_is_monthly_on_document: optionalBoolean(
      input.rate_is_monthly_on_document,
    ),
    rate_type: optionalString(input.rate_type),
    tenure_months: optionalTenureMonths(input.tenure_months),
    emi: optionalPositiveNumber(input.emi),
    processing_fee: optionalNonNegativeNumber(input.processing_fee),
    insurance_charges: optionalNonNegativeNumber(input.insurance_charges),
    other_upfront_charges: sanitizeCharges(input.other_upfront_charges),
    penal_charges: optionalString(input.penal_charges),
    foreclosure_charges: optionalString(input.foreclosure_charges),
    apr_stated_percent: optionalNonNegativeNumber(input.apr_stated_percent),
    cooling_off_days: optionalNonNegativeNumber(input.cooling_off_days),
    grievance_contact: optionalString(input.grievance_contact),
    is_digital_loan: optionalBoolean(input.is_digital_loan),
  };
}

export function sanitizeAndMaskLoanTerms(raw: unknown): {
  terms: LoanTerms;
  maskedCount: number;
} {
  const normalized = normalizeLoanTerms(raw);
  const { terms, count } = maskLoanTerms(normalized);
  return { terms, maskedCount: count };
}
