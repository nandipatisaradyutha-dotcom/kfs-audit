import { describe, expect, it } from "vitest";
import { SAMPLES, SAMPLE_TERMS } from "../server/samples.ts";

describe("samples", () => {
  it("includes all three fictional sample documents", () => {
    expect(Object.keys(SAMPLES).sort()).toEqual(["check", "fair", "red_flag"]);
    expect(SAMPLES.fair).toContain("Nilgiri Example Bank");
    expect(SAMPLES.check).toContain("Kaveri Example Finance");
    expect(SAMPLES.red_flag).toContain("RupeeLeaf Demo App");
  });

  it("defines expected extracted terms for each sample", () => {
    expect(SAMPLE_TERMS.fair.principal).toBe(300000);
    expect(SAMPLE_TERMS.fair.tenure_months).toBe(36);
    expect(SAMPLE_TERMS.fair.emi).toBe(9893);

    expect(SAMPLE_TERMS.check.principal).toBe(80000);
    expect(SAMPLE_TERMS.check.emi).toBeNull();
    expect(SAMPLE_TERMS.check.apr_stated_percent).toBeNull();
    expect(SAMPLE_TERMS.check.penal_charges).toBeTruthy();

    expect(SAMPLE_TERMS.red_flag.principal).toBe(50000);
    expect(SAMPLE_TERMS.red_flag.interest_rate_percent).toBe(24);
    expect(SAMPLE_TERMS.red_flag.rate_is_monthly_on_document).toBe(true);
    expect(SAMPLE_TERMS.red_flag.other_upfront_charges).toEqual([
      { name: "Platform fee", amount: 999 },
    ]);
  });
});
