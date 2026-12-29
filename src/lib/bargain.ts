/**
 * Pure what-if maths and message builders for Bargain mode.
 * Reuses computeNumbers from server/audit.ts (which calls server/apr.ts)
 * so formulas are never duplicated and the original audit is never mutated.
 */

import { computeNumbers } from "../../server/audit.ts";
import type { AuditResult, Language, LoanTerms, Numbers } from "../types.ts";
import { fillTemplate, formatInr, formatPercent } from "./format.ts";
import { getMessages, type Messages } from "../i18n/index.ts";

export interface BargainFeeItem {
  id: string;
  kind: "processing_fee" | "insurance_charges" | "other";
  otherIndex?: number;
  name: string;
  originalAmount: number;
  step: number;
}

export interface ChangedBargainFee {
  id: string;
  name: string;
  oldAmount: number;
  newAmount: number;
}

export interface BargainResult {
  newNumbers: Numbers;
  originalApr: number;
  newApr: number | null;
  netDisbursed: number;
  savings: number;
  totalFeesNow: number;
  changedFees: ChangedBargainFee[];
  hasChanges: boolean;
  allWaived: boolean;
}

function roundWholeRupee(value: number): number {
  return Math.round(value);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function isPositiveFinite(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function clampFeeAmount(value: number, maxAmount: number): number {
  if (!Number.isFinite(value)) return maxAmount;
  const rounded = roundWholeRupee(value);
  return Math.min(Math.max(rounded, 0), roundWholeRupee(maxAmount));
}

export function feeStepFor(originalAmount: number): number {
  return Math.max(1, Math.round(originalAmount * 0.01));
}

/**
 * Snaps a stepped slider value to the original fee amount when the next step
 * would go past it (e.g. 990 with step 10 snaps back to 999).
 */
export function snapFeeSliderValue(
  value: number,
  originalAmount: number,
  step: number,
): number {
  const maxAmount = roundWholeRupee(originalAmount);
  if (!Number.isFinite(value)) return maxAmount;
  const clamped = clampFeeAmount(value, maxAmount);
  const safeStep = Number.isFinite(step) && step > 0 ? step : 1;
  return clamped + safeStep > maxAmount ? maxAmount : clamped;
}

/**
 * Extracts every positive upfront charge from the loan terms into slider rows.
 */
export function extractBargainFees(
  terms: LoanTerms,
  labels: { processingFee: string; insurance: string } = {
    processingFee: "Processing fee",
    insurance: "Insurance",
  },
): BargainFeeItem[] {
  const items: BargainFeeItem[] = [];

  if (isPositiveFinite(terms.processing_fee)) {
    const rounded = roundWholeRupee(terms.processing_fee);
    items.push({
      id: "processing_fee",
      kind: "processing_fee",
      name: labels.processingFee,
      originalAmount: rounded,
      step: feeStepFor(rounded),
    });
  }

  if (isPositiveFinite(terms.insurance_charges)) {
    const rounded = roundWholeRupee(terms.insurance_charges);
    items.push({
      id: "insurance_charges",
      kind: "insurance_charges",
      name: labels.insurance,
      originalAmount: rounded,
      step: feeStepFor(rounded),
    });
  }

  (terms.other_upfront_charges ?? []).forEach((charge, index) => {
    if (isPositiveFinite(charge?.amount)) {
      const rounded = roundWholeRupee(charge.amount);
      items.push({
        id: `other_${index}`,
        kind: "other",
        otherIndex: index,
        name: charge.name?.trim() || `Other charge ${index + 1}`,
        originalAmount: rounded,
        step: feeStepFor(rounded),
      });
    }
  });

  return items;
}

/**
 * Bargain mode shows only when principal, tenure, EMI, and true APR exist
 * and there is at least one upfront fee above zero.
 */
export function canShowBargainMode(audit: AuditResult): boolean {
  const { terms, numbers } = audit;
  if (!isPositiveFinite(terms.principal)) return false;
  if (!isPositiveFinite(terms.tenure_months)) return false;
  if (!isPositiveFinite(numbers.emi_used)) return false;
  if (
    numbers.true_apr_percent === null ||
    !Number.isFinite(numbers.true_apr_percent)
  ) {
    return false;
  }
  return extractBargainFees(terms).length > 0;
}

/**
 * Builds the initial map of fee id -> original rounded rupee amount.
 */
export function initialFeeAmounts(
  fees: ReadonlyArray<BargainFeeItem>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const fee of fees) {
    out[fee.id] = fee.originalAmount;
  }
  return out;
}

/**
 * Computes updated loan figures with EMI and tenure held fixed,
 * changing only upfront fees via server/audit.ts -> computeNumbers().
 */
export function computeBargainResult(
  originalAudit: AuditResult,
  fees: ReadonlyArray<BargainFeeItem>,
  currentAmounts: Readonly<Record<string, number>>,
): BargainResult {
  const { terms, numbers } = originalAudit;
  const clampedById = new Map<string, number>();

  for (const fee of fees) {
    const raw = currentAmounts[fee.id] ?? fee.originalAmount;
    clampedById.set(fee.id, clampFeeAmount(raw, fee.originalAmount));
  }

  const nextOtherCharges = (terms.other_upfront_charges ?? []).map(
    (charge, index) => {
      const id = `other_${index}`;
      if (!clampedById.has(id)) {
        return { ...charge };
      }
      return {
        ...charge,
        amount: clampedById.get(id) ?? charge.amount,
      };
    },
  );

  const adjustedTerms: LoanTerms = {
    ...terms,
    emi: numbers.emi_used,
    processing_fee: clampedById.has("processing_fee")
      ? (clampedById.get("processing_fee") ?? 0)
      : terms.processing_fee,
    insurance_charges: clampedById.has("insurance_charges")
      ? (clampedById.get("insurance_charges") ?? 0)
      : terms.insurance_charges,
    other_upfront_charges: nextOtherCharges,
  };

  const newNumbers = computeNumbers(adjustedTerms);
  const changedFees: ChangedBargainFee[] = [];
  for (const fee of fees) {
    const nextAmount = clampedById.get(fee.id) ?? fee.originalAmount;
    if (nextAmount !== fee.originalAmount) {
      changedFees.push({
        id: fee.id,
        name: fee.name,
        oldAmount: fee.originalAmount,
        newAmount: nextAmount,
      });
    }
  }

  const originalApr = numbers.true_apr_percent ?? 0;
  const totalFeesNow = newNumbers.upfront_fees;
  const savings = Math.max(0, round2(numbers.upfront_fees - totalFeesNow));
  const netDisbursed =
    newNumbers.net_disbursed ?? (terms.principal ?? 0) - totalFeesNow;
  const allWaived =
    fees.length > 0 &&
    fees.every((fee) => (clampedById.get(fee.id) ?? fee.originalAmount) === 0);

  return {
    newNumbers,
    originalApr,
    newApr: newNumbers.true_apr_percent,
    netDisbursed,
    savings,
    totalFeesNow,
    changedFees,
    hasChanges: changedFees.length > 0,
    allWaived,
  };
}

/**
 * Generates the fixed-template message to the lender with only principal,
 * changed fee names/amounts, and original vs new true APR.
 * Never includes borrower name, lender name, account, phone, or masked fields.
 */
export function buildBargainMessage(options: {
  language: Language;
  principal: number;
  oldApr: number;
  newApr: number;
  changedFees: ReadonlyArray<ChangedBargainFee>;
  messages?: Messages;
}): string {
  const { language, principal, oldApr, newApr, changedFees } = options;
  if (changedFees.length === 0) {
    return "";
  }

  const t = options.messages ?? getMessages(language);
  const principalText = formatInr(principal, t);
  const oldAprText = formatPercent(oldApr, t);
  const newAprText = formatPercent(newApr, t);

  const lines = [
    fillTemplate(t.bargain.messageIntro, { principal: principalText }),
    ...changedFees.map((fee) =>
      fillTemplate(t.bargain.messageLine, {
        fee: fee.name,
        old: formatInr(fee.oldAmount, t),
        new: formatInr(fee.newAmount, t),
      }),
    ),
    fillTemplate(t.bargain.messageOutro, {
      oldApr: oldAprText,
      newApr: newAprText,
    }),
  ];

  return lines.join("\n");
}

/**
 * Builds the WhatsApp share link opening in a new tab with encoded message text.
 */
export function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}
