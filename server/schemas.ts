/**
 * Core data models for KFS Audit.
 * Kept to plain JSON-serializable types so they map directly to Gemini response schemas.
 */

export type Language = "en" | "hi" | "te";

export const LANGUAGE_NAMES: Record<Language, string> = {
  en: "English",
  hi: "Hindi (Devanagari script)",
  te: "Telugu (Telugu script)",
};

export interface Charge {
  name: string;
  amount: number;
}

export interface LoanTerms {
  document_kind: string | null;
  lender_name: string | null;
  loan_type: string | null;
  principal: number | null;
  interest_rate_percent: number | null;
  rate_is_monthly_on_document: boolean | null;
  rate_type: string | null;
  tenure_months: number | null;
  emi: number | null;
  processing_fee: number | null;
  insurance_charges: number | null;
  other_upfront_charges: Charge[];
  penal_charges: string | null;
  foreclosure_charges: string | null;
  apr_stated_percent: number | null;
  cooling_off_days: number | null;
  grievance_contact: string | null;
  is_digital_loan: boolean | null;
}

export const LOAN_TERMS_FIELD_DESCRIPTIONS: Record<keyof LoanTerms, string> = {
  document_kind: "KFS, sanction letter, loan app offer, or other",
  lender_name: "Name of the bank, NBFC, or lending app as written",
  loan_type: "Type of loan (e.g. personal loan, two-wheeler loan, instant loan)",
  principal: "Sanctioned loan principal amount in rupees as a plain number",
  interest_rate_percent: "Annual interest rate percent (always yearly; multiply monthly rate by 12)",
  rate_is_monthly_on_document: "True if the interest rate on the document is stated per month",
  rate_type: "Interest rate type: fixed or floating",
  tenure_months: "Loan repayment tenure in months",
  emi: "Equated monthly instalment amount in rupees",
  processing_fee: "Processing fee amount in rupees",
  insurance_charges: "Insurance or loan protection charges in rupees",
  other_upfront_charges: "Other one-time upfront charges (platform fee, documentation fee, stamp duty, etc.) excluding processing fee and insurance",
  penal_charges: "Late payment or penal charges description as written",
  foreclosure_charges: "Prepayment or foreclosure charges description as written",
  apr_stated_percent: "Annual Percentage Rate (APR) exactly as stated on the document",
  cooling_off_days: "Cooling-off or look-up period in days",
  grievance_contact: "Grievance redressal officer name, email, or phone contact",
  is_digital_loan: "True if this is a digital or loan-app offer",
};

export enum Severity {
  info = "info",
  warning = "warning",
  critical = "critical",
}

export interface Finding {
  code: string;
  severity: Severity;
  params: Record<string, string>;
}

export enum Verdict {
  FAIR = "FAIR",
  CHECK_THIS = "CHECK_THIS",
  RED_FLAG = "RED_FLAG",
}

export interface Numbers {
  emi_used: number | null;
  emi_was_calculated: boolean;
  upfront_fees: number;
  net_disbursed: number | null;
  total_repayment: number | null;
  total_cost: number | null;
  true_apr_percent: number | null;
  effective_annual_rate_percent: number | null;
}

export interface AuditResult {
  terms: LoanTerms;
  numbers: Numbers;
  verdict: Verdict;
  findings: Finding[];
  masked_items: number;
  saved?: boolean;
}

export interface Explanation {
  summary: string;
  looks_fair: string[];
  worth_checking: string[];
  questions_for_lender: string[];
  saved?: boolean;
}

export interface ExplainRequest {
  audit: AuditResult;
  language?: Language;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text: string;
}

export interface CoachRequest {
  messages: ChatMessage[];
  audit: AuditResult | null;
  mode?: "ask" | "roleplay";
  language?: Language;
}
