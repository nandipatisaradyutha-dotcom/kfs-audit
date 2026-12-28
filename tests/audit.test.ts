import { describe, expect, it } from "vitest";
import {
  APR_GAP_POINTS,
  EMI_MISMATCH_PERCENT,
  FEE_IMPACT_POINTS,
  HIGH_FEES_PERCENT,
  VERY_HIGH_APR,
  audit,
  computeNumbers,
} from "../server/audit.ts";
import { SAMPLE_TERMS } from "../server/samples.ts";
import { Severity, Verdict, type LoanTerms } from "../server/schemas.ts";

describe("audit constants", () => {
  it("matches specification thresholds", () => {
    expect(APR_GAP_POINTS).toBe(1.0);
    expect(FEE_IMPACT_POINTS).toBe(5.0);
    expect(HIGH_FEES_PERCENT).toBe(3.0);
    expect(VERY_HIGH_APR).toBe(36.0);
    expect(EMI_MISMATCH_PERCENT).toBe(2.0);
  });
});

describe("audit samples", () => {
  it("audits fair bank KFS as FAIR with true APR around 12.2%", () => {
    const result = audit(SAMPLE_TERMS.fair);

    expect(result.verdict).toBe(Verdict.FAIR);
    expect(result.numbers.emi_was_calculated).toBe(false);
    expect(result.numbers.upfront_fees).toBe(3000);
    expect(result.numbers.net_disbursed).toBe(297000);
    expect(result.numbers.total_repayment).toBe(356148);
    expect(result.numbers.total_cost).toBe(59148);
    expect(result.numbers.true_apr_percent).not.toBeNull();
    expect(Math.abs(result.numbers.true_apr_percent! - 12.2)).toBeLessThanOrEqual(
      0.05,
    );
    expect(result.findings.map((f) => f.code)).toEqual(["APR_MATCHES"]);
    expect(result.findings[0].severity).toBe(Severity.info);
  });

  it("audits check sanction letter as CHECK_THIS with calculated EMI and exact missing fields", () => {
    const result = audit(SAMPLE_TERMS.check);

    expect(result.verdict).toBe(Verdict.CHECK_THIS);
    expect(result.numbers.emi_was_calculated).toBe(true);
    expect(result.numbers.emi_used).not.toBeNull();
    expect(result.numbers.emi_used!).toBeCloseTo(3841.03, 1);
    expect(result.numbers.upfront_fees).toBe(1500);
    expect(result.numbers.net_disbursed).toBe(78500);

    const codes = result.findings.map((f) => f.code);
    expect(codes).toEqual(["APR_NOT_STATED", "MISSING_FIELD", "MISSING_FIELD"]);

    const missingFields = result.findings
      .filter((f) => f.code === "MISSING_FIELD")
      .map((f) => f.params.field);
    expect(missingFields).toEqual(["cooling_off_days", "grievance_contact"]);
  });

  it("audits red flag loan app offer as RED_FLAG with true APR 84.41%", () => {
    const result = audit(SAMPLE_TERMS.red_flag);

    expect(result.verdict).toBe(Verdict.RED_FLAG);
    expect(result.numbers.emi_was_calculated).toBe(false);
    expect(result.numbers.upfront_fees).toBe(7499);
    expect(result.numbers.net_disbursed).toBe(42501);
    expect(result.numbers.total_repayment).toBe(53556);
    expect(result.numbers.total_cost).toBe(11055);
    expect(result.numbers.true_apr_percent).toBeCloseTo(84.41, 2);

    const codes = result.findings.map((f) => f.code);
    expect(codes).toEqual([
      "APR_UNDERSTATED",
      "FEES_RAISE_COST",
      "VERY_HIGH_APR",
      "MONTHLY_RATE_SHOWN",
      "HIGH_UPFRONT_FEES",
      "INSURANCE_ADDED",
      "MISSING_FIELD",
      "MISSING_FIELD",
    ]);

    const byCode = new Map(result.findings.map((f) => [f.code, f]));
    expect(byCode.get("APR_UNDERSTATED")?.severity).toBe(Severity.critical);
    expect(byCode.get("APR_UNDERSTATED")?.params).toEqual({
      stated: "24.00",
      true_apr: "84.41",
    });
    expect(byCode.get("VERY_HIGH_APR")?.severity).toBe(Severity.critical);
    expect(byCode.get("VERY_HIGH_APR")?.params).toEqual({
      true_apr: "84.41",
      limit: "36.00",
    });
    expect(byCode.get("MONTHLY_RATE_SHOWN")?.params).toEqual({
      monthly: "2.00",
      yearly: "24.00",
    });
    expect(byCode.get("HIGH_UPFRONT_FEES")?.params).toEqual({
      fees: "7,499",
      share: "15.00",
      limit: "3.00",
    });
    expect(byCode.get("INSURANCE_ADDED")?.params).toEqual({
      amount: "1,500",
    });
  });
});

describe("audit rules edge cases", () => {
  it("adds NUMBERS_MASKED as info without changing FAIR verdict", () => {
    const result = audit(SAMPLE_TERMS.fair, 3);
    expect(result.verdict).toBe(Verdict.FAIR);
    expect(result.masked_items).toBe(3);
    expect(result.findings[result.findings.length - 1]).toEqual({
      code: "NUMBERS_MASKED",
      severity: Severity.info,
      params: { count: "3" },
    });
  });

  it("flags EMI_MISMATCH when stated EMI is 12000 on fair sample", () => {
    const modified: LoanTerms = { ...SAMPLE_TERMS.fair, emi: 12000 };
    const result = audit(modified);
    const mismatch = result.findings.find((f) => f.code === "EMI_MISMATCH");
    expect(mismatch).toBeDefined();
    expect(mismatch?.severity).toBe(Severity.warning);
    expect(mismatch?.params).toEqual({
      emi: "12,000",
      implied: "9,893",
    });
  });

  it("returns only upfront_fees and CANNOT_COMPUTE when principal or tenure is missing", () => {
    const sparse: LoanTerms = {
      ...SAMPLE_TERMS.fair,
      principal: null,
      processing_fee: 1000,
      insurance_charges: 500,
      other_upfront_charges: [
        { name: "Doc fee", amount: 250 },
        { name: "Negative rebate", amount: -100 },
      ],
    };

    const nums = computeNumbers(sparse);
    expect(nums.upfront_fees).toBe(1750);
    expect(nums.emi_used).toBeNull();
    expect(nums.true_apr_percent).toBeNull();

    const result = audit(sparse);
    expect(result.verdict).toBe(Verdict.CHECK_THIS);
    expect(result.findings[0]).toEqual({
      code: "CANNOT_COMPUTE",
      severity: Severity.warning,
      params: {},
    });
  });

  it("stops cleanly with CANNOT_COMPUTE when both EMI and rate are missing", () => {
    const terms: LoanTerms = {
      ...SAMPLE_TERMS.fair,
      emi: null,
      interest_rate_percent: null,
    };

    const result = audit(terms);
    expect(result.numbers.emi_used).toBeNull();
    expect(result.numbers.true_apr_percent).toBeNull();
    expect(result.findings[0].code).toBe("CANNOT_COMPUTE");
  });
});
