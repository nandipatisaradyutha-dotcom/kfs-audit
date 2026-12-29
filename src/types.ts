export type Language = "en" | "hi" | "te";

export type SampleKey = "fair" | "check" | "red_flag";

export type Severity = "info" | "warning" | "critical";

export type Verdict = "FAIR" | "CHECK_THIS" | "RED_FLAG";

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

export interface Finding {
  code: string;
  severity: Severity;
  params: Record<string, string>;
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

export interface HealthInfo {
  status: string;
  model: string;
  backup_model?: string;
  fake: boolean;
}

export type SamplesMap = Record<SampleKey, string>;
