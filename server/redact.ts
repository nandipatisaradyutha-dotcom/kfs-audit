/**
 * Sensitive-number masking before external AI calls.
 * Pattern order matters: CARD runs before AADHAAR so a 16-digit card number
 * is masked as [CARD] instead of being partially matched as [AADHAAR].
 */

import type { LoanTerms } from "./schemas.ts";

const REDACTION_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "[EMAIL]", regex: /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g },
  { label: "[PAN]", regex: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/gi },
  { label: "[CARD]", regex: /\b(?:[0-9]{4}[ -]?){3}[0-9]{4}\b/g },
  { label: "[AADHAAR]", regex: /\b[2-9][0-9]{3}[ -]?[0-9]{4}[ -]?[0-9]{4}\b/g },
  { label: "[PHONE]", regex: /(?<![\w+])(?:\+91[ -]?|91-|0)[6-9][0-9]{4}[ -]?[0-9]{5}\b/g },
  { label: "[PHONE]", regex: /(?<=\b(?:phone|mobile|mob|tel|telephone|call|contact|whatsapp|helpline|sms)\b[^\n0-9]{0,20})[6-9][0-9]{4}[ -][0-9]{5}\b/gi },
  { label: "[PHONE]", regex: /(?<!\w)(?:\+91[ -]?|0)?[6-9][0-9]{9}\b/g },
  { label: "[ACCOUNT]", regex: /\b[0-9]{9,18}\b/g },
];

export interface MaskResult {
  masked: string;
  count: number;
}

/**
 * Replaces sensitive identifiers in `text` with bracketed placeholders and returns the count.
 */
export function mask(text: string): MaskResult {
  let result = text;
  let count = 0;

  for (const { label, regex } of REDACTION_PATTERNS) {
    result = result.replace(regex, () => {
      count += 1;
      return label;
    });
  }

  return { masked: result, count };
}

function maskOptional(
  value: string | null,
  acc: { count: number },
): string | null {
  if (value === null || value === undefined) {
    return value;
  }
  const { masked, count } = mask(value);
  acc.count += count;
  return masked;
}

/**
 * Masks free-text fields returned by Gemini (e.g. from photos) and returns the extra count.
 */
export function maskLoanTerms(terms: LoanTerms): {
  terms: LoanTerms;
  count: number;
} {
  const acc = { count: 0 };

  const maskedTerms: LoanTerms = {
    ...terms,
    lender_name: maskOptional(terms.lender_name, acc),
    document_kind: maskOptional(terms.document_kind, acc),
    loan_type: maskOptional(terms.loan_type, acc),
    rate_type: maskOptional(terms.rate_type, acc),
    penal_charges: maskOptional(terms.penal_charges, acc),
    foreclosure_charges: maskOptional(terms.foreclosure_charges, acc),
    grievance_contact: maskOptional(terms.grievance_contact, acc),
    other_upfront_charges: (terms.other_upfront_charges ?? []).map((charge) => {
      const { masked, count } = mask(charge.name);
      acc.count += count;
      return { ...charge, name: masked };
    }),
  };

  return { terms: maskedTerms, count: acc.count };
}
