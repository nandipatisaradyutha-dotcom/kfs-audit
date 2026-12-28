import { describe, expect, it } from "vitest";
import { mask, maskLoanTerms } from "../server/redact.ts";
import { SAMPLES, SAMPLE_TERMS } from "../server/samples.ts";

describe("mask", () => {
  it("masks email addresses", () => {
    const res = mask("Contact Ms A. Example at grievance@nilgiri-example.test today.");
    expect(res.masked).toBe("Contact Ms A. Example at [EMAIL] today.");
    expect(res.count).toBe(1);
  });

  it("masks PAN numbers case-insensitively", () => {
    for (const pan of ["ABCDE1234F", "abcde1234f", "AbCdE1234f"]) {
      const res = mask(`PAN: ${pan}`);
      expect(res.masked).toBe("PAN: [PAN]");
      expect(res.count).toBe(1);
    }
  });

  it("masks 16-digit card numbers as [CARD], not [AADHAAR]", () => {
    for (const card of [
      "4111 2222 3333 4444",
      "4111-2222-3333-4444",
      "4111222233334444",
    ]) {
      const res = mask(`Card ${card}`);
      expect(res.masked).toBe("Card [CARD]");
      expect(res.masked).not.toContain("[AADHAAR]");
      expect(res.count).toBe(1);
    }
  });

  it("masks 12-digit Aadhaar numbers as [AADHAAR], not [ACCOUNT]", () => {
    for (const aadhaar of [
      "2345 6789 0123",
      "2345-6789-0123",
      "234567890123",
    ]) {
      const res = mask(`ID ${aadhaar}`);
      expect(res.masked).toBe("ID [AADHAAR]");
      expect(res.masked).not.toContain("[ACCOUNT]");
      expect(res.count).toBe(1);
    }
  });

  it("masks Indian phone numbers including spaced and hyphenated forms", () => {
    for (const phone of [
      "9876543210",
      "09876543210",
      "+91 9876543210",
      "+91-9876543210",
      "+91 98765 43210",
      "+91-98765-43210",
      "098765 43210",
      "91-98765 43210",
      "98765 43210",
      "98765-43210",
    ]) {
      const res = mask(`Call ${phone}`);
      expect(res.masked, `failed for ${phone}`).toBe("Call [PHONE]");
      expect(res.count, `count failed for ${phone}`).toBe(1);
    }

    for (const label of ["Phone:", "Mobile:", "Contact", "WhatsApp", "SMS"]) {
      const res = mask(`${label} 98765 43210`);
      expect(res.masked, `failed for ${label}`).toBe(`${label} [PHONE]`);
      expect(res.count).toBe(1);
    }
  });

  it("masks bank account numbers of 9-18 digits", () => {
    const res = mask("Savings account: 123456789012");
    expect(res.masked).toBe("Savings account: [ACCOUNT]");
    expect(res.count).toBe(1);
  });

  it("leaves normal Indian formatted amounts and EMI/Loan number pairs unchanged", () => {
    for (const input of [
      "Sanctioned loan amount: Rs 3,00,000 and EMI Rs 9,893",
      "EMI 85000 10500 60000",
      "Loan 85000 10500",
    ]) {
      const res = mask(input);
      expect(res.masked).toBe(input);
      expect(res.count).toBe(0);
    }
  });

  it("masks sensitive identifiers across sample documents", () => {
    const fair = mask(SAMPLES.fair);
    expect(fair.masked).toContain("[PAN]");
    expect(fair.masked).toContain("[ACCOUNT]");
    expect(fair.masked).toContain("[EMAIL]");
    expect(fair.masked).toContain("Rs 3,00,000");
    expect(fair.count).toBe(3);

    const redFlag = mask(SAMPLES.red_flag);
    expect(redFlag.masked).toContain("[PHONE]");
    expect(redFlag.masked).toContain("Rs 50,000");
    expect(redFlag.count).toBe(1);

    const check = mask(SAMPLES.check);
    expect(check.count).toBe(0);
  });
});

describe("maskLoanTerms", () => {
  it("masks free-text fields including document_kind, loan_type, rate_type, and charge names", () => {
    const { terms, count } = maskLoanTerms({
      ...SAMPLE_TERMS.fair,
      document_kind: "KFS for abcde1234f",
      loan_type: "Personal loan phone 98765 43210",
      rate_type: "Fixed ref 123456789012",
      other_upfront_charges: [{ name: "Fee paid to 9876543210", amount: 500 }],
    });

    expect(terms.document_kind).toBe("KFS for [PAN]");
    expect(terms.loan_type).toBe("Personal loan phone [PHONE]");
    expect(terms.rate_type).toBe("Fixed ref [ACCOUNT]");
    expect(terms.grievance_contact).toBe("Ms A. Example, [EMAIL]");
    expect(terms.other_upfront_charges[0].name).toBe("Fee paid to [PHONE]");
    expect(count).toBe(5);
  });
});
