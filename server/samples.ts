/**
 * Fictional sample documents and their expected extracted LoanTerms.
 */

import type { LoanTerms } from "./schemas.ts";

export type SampleKey = "fair" | "check" | "red_flag";

export const SAMPLES: Record<SampleKey, string> = {
  fair: [
    "FICTIONAL SAMPLE - NOT A REAL LENDER",
    "Nilgiri Example Bank - Key Fact Statement (Personal Loan)",
    "Borrower: R. Demo   PAN: ABCDE1234F   Savings account: 123456789012",
    "Sanctioned loan amount: Rs 3,00,000",
    "Rate of interest: 11.50% per annum (fixed)",
    "Tenure: 36 months",
    "EMI: Rs 9,893",
    "Processing fee: Rs 3,000 (deducted at disbursal)",
    "Insurance: none",
    "Annual Percentage Rate (APR): 12.20%",
    "Penal charges: 2% per month on the overdue instalment only",
    "Foreclosure charges: nil after 12 EMIs",
    "Cooling-off / look-up period: 3 days",
    "Grievance redressal officer: Ms A. Example, grievance@nilgiri-example.test",
  ].join("\n"),

  check: [
    "FICTIONAL SAMPLE - NOT A REAL LENDER",
    "Kaveri Example Finance - Sanction Letter (Two-wheeler loan)",
    "Loan amount sanctioned: Rs 80,000",
    "Interest rate: 14% p.a. (reducing balance)",
    "Tenure: 24 months",
    "Processing charges: Rs 1,500",
    "Penal interest: 24% p.a. on overdue amount",
  ].join("\n"),

  red_flag: [
    "FICTIONAL SAMPLE - NOT A REAL LENDER",
    "RupeeLeaf Demo App - Your instant loan is ready!",
    "Loan amount: Rs 50,000",
    "Interest: just 2% per month",
    "Repay in 6 easy EMIs of Rs 8,926",
    "Processing fee: Rs 5,000",
    "Loan protection insurance: Rs 1,500",
    "Platform fee: Rs 999",
    "APR: 24%",
    "Late payment: Rs 500 per day",
    "Help: chat with us in the app",
    "Registered mobile: 9876543210",
  ].join("\n"),
};

export const SAMPLE_TERMS: Record<SampleKey, LoanTerms> = {
  fair: {
    document_kind: "KFS",
    lender_name: "Nilgiri Example Bank",
    loan_type: "Personal Loan",
    principal: 300000,
    interest_rate_percent: 11.5,
    rate_is_monthly_on_document: false,
    rate_type: "fixed",
    tenure_months: 36,
    emi: 9893,
    processing_fee: 3000,
    insurance_charges: 0,
    other_upfront_charges: [],
    penal_charges: "2% per month on the overdue instalment only",
    foreclosure_charges: "nil after 12 EMIs",
    apr_stated_percent: 12.2,
    cooling_off_days: 3,
    grievance_contact: "Ms A. Example, grievance@nilgiri-example.test",
    is_digital_loan: false,
  },

  check: {
    document_kind: "sanction letter",
    lender_name: "Kaveri Example Finance",
    loan_type: "Two-wheeler loan",
    principal: 80000,
    interest_rate_percent: 14,
    rate_is_monthly_on_document: false,
    rate_type: null,
    tenure_months: 24,
    emi: null,
    processing_fee: 1500,
    insurance_charges: null,
    other_upfront_charges: [],
    penal_charges: "24% p.a. on overdue amount",
    foreclosure_charges: null,
    apr_stated_percent: null,
    cooling_off_days: null,
    grievance_contact: null,
    is_digital_loan: null,
  },

  red_flag: {
    document_kind: "loan app offer",
    lender_name: "RupeeLeaf Demo App",
    loan_type: "instant loan",
    principal: 50000,
    interest_rate_percent: 24,
    rate_is_monthly_on_document: true,
    rate_type: null,
    tenure_months: 6,
    emi: 8926,
    processing_fee: 5000,
    insurance_charges: 1500,
    other_upfront_charges: [{ name: "Platform fee", amount: 999 }],
    penal_charges: "Rs 500 per day",
    foreclosure_charges: null,
    apr_stated_percent: 24,
    cooling_off_days: null,
    grievance_contact: null,
    is_digital_loan: true,
  },
};
