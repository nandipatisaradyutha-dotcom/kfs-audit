/**
 * Deterministic loan audit rules and verdict.
 * These constants are this app's rules of thumb, not RBI limits.
 */

import { emiFor, trueApr } from "./apr.ts";
import {
  type AuditResult,
  type Finding,
  type LoanTerms,
  type Numbers,
  Severity,
  Verdict,
} from "./schemas.ts";

export const APR_GAP_POINTS = 1.0;
export const FEE_IMPACT_POINTS = 5.0;
export const HIGH_FEES_PERCENT = 3.0;
export const VERY_HIGH_APR = 36.0;
export const EMI_MISMATCH_PERCENT = 2.0;

const PERCENT_FORMAT = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const RUPEE_FORMAT = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function formatPercent(value: number): string {
  return PERCENT_FORMAT.format(value);
}

function formatRupees(value: number): string {
  return RUPEE_FORMAT.format(Math.round(value));
}

function positiveAmount(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

/**
 * Sum upfront fees: processing_fee + insurance_charges + positive other_upfront_charges.
 */
export function sumUpfrontFees(terms: LoanTerms): number {
  const otherSum = (terms.other_upfront_charges ?? []).reduce(
    (sum, charge) => sum + positiveAmount(charge?.amount),
    0,
  );
  return (
    positiveAmount(terms.processing_fee) +
    positiveAmount(terms.insurance_charges) +
    otherSum
  );
}

/**
 * Compute derived financial numbers from extracted LoanTerms.
 */
export function computeNumbers(terms: LoanTerms): Numbers {
  const upfrontFees = sumUpfrontFees(terms);
  const base: Numbers = {
    emi_used: null,
    emi_was_calculated: false,
    upfront_fees: round2(upfrontFees),
    net_disbursed: null,
    total_repayment: null,
    total_cost: null,
    true_apr_percent: null,
    effective_annual_rate_percent: null,
  };

  if (
    terms.principal === null ||
    terms.principal === undefined ||
    terms.principal <= 0 ||
    terms.tenure_months === null ||
    terms.tenure_months === undefined ||
    terms.tenure_months <= 0
  ) {
    return base;
  }

  let emiUsed: number;
  let emiWasCalculated = false;

  if (terms.emi !== null && terms.emi !== undefined && terms.emi > 0) {
    emiUsed = terms.emi;
  } else if (
    terms.interest_rate_percent !== null &&
    terms.interest_rate_percent !== undefined &&
    terms.interest_rate_percent >= 0
  ) {
    emiUsed = emiFor(
      terms.principal,
      terms.interest_rate_percent,
      terms.tenure_months,
    );
    emiWasCalculated = true;
  } else {
    return base;
  }

  const netDisbursed = terms.principal - upfrontFees;
  const totalRepayment = emiUsed * terms.tenure_months;
  const totalCost = totalRepayment - netDisbursed;
  const aprResult = trueApr(netDisbursed, emiUsed, terms.tenure_months);

  return {
    emi_used: round2(emiUsed),
    emi_was_calculated: emiWasCalculated,
    upfront_fees: round2(upfrontFees),
    net_disbursed: round2(netDisbursed),
    total_repayment: round2(totalRepayment),
    total_cost: round2(totalCost),
    true_apr_percent: aprResult !== null ? round2(aprResult[0]) : null,
    effective_annual_rate_percent:
      aprResult !== null ? round2(aprResult[1]) : null,
  };
}

const REQUIRED_DISCLOSURE_FIELDS: ReadonlyArray<
  "cooling_off_days" | "grievance_contact" | "penal_charges"
> = ["cooling_off_days", "grievance_contact", "penal_charges"];

function isFieldMissing(value: unknown): boolean {
  if (value === null || value === undefined) {
    return true;
  }
  if (typeof value === "string" && value.trim() === "") {
    return true;
  }
  return false;
}

/**
 * Run deterministic audit checks and compute verdict from LoanTerms.
 */
export function audit(terms: LoanTerms, maskedItems = 0): AuditResult {
  const numbers = computeNumbers(terms);
  const findings: Finding[] = [];

  if (numbers.true_apr_percent === null) {
    findings.push({
      code: "CANNOT_COMPUTE",
      severity: Severity.warning,
      params: {},
    });
  } else if (
    terms.apr_stated_percent === null ||
    terms.apr_stated_percent === undefined
  ) {
    findings.push({
      code: "APR_NOT_STATED",
      severity: Severity.warning,
      params: { true_apr: formatPercent(numbers.true_apr_percent) },
    });
  } else if (
    numbers.true_apr_percent - terms.apr_stated_percent >
    APR_GAP_POINTS
  ) {
    findings.push({
      code: "APR_UNDERSTATED",
      severity: Severity.critical,
      params: {
        stated: formatPercent(terms.apr_stated_percent),
        true_apr: formatPercent(numbers.true_apr_percent),
      },
    });
  } else {
    findings.push({
      code: "APR_MATCHES",
      severity: Severity.info,
      params: {
        stated: formatPercent(terms.apr_stated_percent),
        true_apr: formatPercent(numbers.true_apr_percent),
      },
    });
  }

  if (
    numbers.true_apr_percent !== null &&
    terms.interest_rate_percent !== null &&
    terms.interest_rate_percent !== undefined &&
    numbers.true_apr_percent - terms.interest_rate_percent > FEE_IMPACT_POINTS
  ) {
    findings.push({
      code: "FEES_RAISE_COST",
      severity: Severity.warning,
      params: {
        rate: formatPercent(terms.interest_rate_percent),
        true_apr: formatPercent(numbers.true_apr_percent),
      },
    });
  }

  if (
    numbers.true_apr_percent !== null &&
    numbers.true_apr_percent > VERY_HIGH_APR
  ) {
    findings.push({
      code: "VERY_HIGH_APR",
      severity: Severity.critical,
      params: {
        true_apr: formatPercent(numbers.true_apr_percent),
        limit: formatPercent(VERY_HIGH_APR),
      },
    });
  }

  if (
    terms.rate_is_monthly_on_document &&
    terms.interest_rate_percent !== null &&
    terms.interest_rate_percent !== undefined
  ) {
    findings.push({
      code: "MONTHLY_RATE_SHOWN",
      severity: Severity.warning,
      params: {
        monthly: formatPercent(terms.interest_rate_percent / 12),
        yearly: formatPercent(terms.interest_rate_percent),
      },
    });
  }

  if (
    terms.principal !== null &&
    terms.principal !== undefined &&
    terms.principal > 0 &&
    (numbers.upfront_fees / terms.principal) * 100 > HIGH_FEES_PERCENT
  ) {
    const share = (numbers.upfront_fees / terms.principal) * 100;
    findings.push({
      code: "HIGH_UPFRONT_FEES",
      severity: Severity.warning,
      params: {
        fees: formatRupees(numbers.upfront_fees),
        share: formatPercent(share),
        limit: formatPercent(HIGH_FEES_PERCENT),
      },
    });
  }

  if (
    terms.insurance_charges !== null &&
    terms.insurance_charges !== undefined &&
    terms.insurance_charges > 0
  ) {
    findings.push({
      code: "INSURANCE_ADDED",
      severity: Severity.warning,
      params: { amount: formatRupees(terms.insurance_charges) },
    });
  }

  if (
    terms.emi !== null &&
    terms.emi !== undefined &&
    terms.emi > 0 &&
    terms.principal !== null &&
    terms.principal !== undefined &&
    terms.principal > 0 &&
    terms.tenure_months !== null &&
    terms.tenure_months !== undefined &&
    terms.tenure_months > 0 &&
    terms.interest_rate_percent !== null &&
    terms.interest_rate_percent !== undefined &&
    terms.interest_rate_percent >= 0
  ) {
    const implied = emiFor(
      terms.principal,
      terms.interest_rate_percent,
      terms.tenure_months,
    );
    if (
      implied > 0 &&
      (Math.abs(terms.emi - implied) / implied) * 100 > EMI_MISMATCH_PERCENT
    ) {
      findings.push({
        code: "EMI_MISMATCH",
        severity: Severity.warning,
        params: {
          emi: formatRupees(terms.emi),
          implied: formatRupees(implied),
        },
      });
    }
  }

  for (const field of REQUIRED_DISCLOSURE_FIELDS) {
    if (isFieldMissing(terms[field])) {
      findings.push({
        code: "MISSING_FIELD",
        severity: Severity.warning,
        params: { field },
      });
    }
  }

  if (maskedItems > 0) {
    findings.push({
      code: "NUMBERS_MASKED",
      severity: Severity.info,
      params: { count: String(maskedItems) },
    });
  }

  let verdict: Verdict;
  if (findings.some((f) => f.severity === Severity.critical)) {
    verdict = Verdict.RED_FLAG;
  } else if (findings.some((f) => f.severity === Severity.warning)) {
    verdict = Verdict.CHECK_THIS;
  } else {
    verdict = Verdict.FAIR;
  }

  return {
    terms,
    numbers,
    verdict,
    findings,
    masked_items: maskedItems,
  };
}
