import { describe, expect, it } from "vitest";
import { emiFor, monthlyIrr, presentValue, trueApr } from "../server/apr.ts";

describe("emiFor", () => {
  it("computes standard reducing-balance EMI", () => {
    const emi = emiFor(300_000, 11.5, 36);
    expect(emi).toBeCloseTo(9892.8, 1);
  });

  it("handles 0% interest rate", () => {
    expect(emiFor(120_000, 0, 12)).toBeCloseTo(10_000, 6);
  });

  it("throws on non-positive principal or months", () => {
    expect(() => emiFor(0, 10, 12)).toThrow(RangeError);
    expect(() => emiFor(-50_000, 10, 12)).toThrow(RangeError);
    expect(() => emiFor(50_000, 10, 0)).toThrow(RangeError);
    expect(() => emiFor(50_000, 10, -6)).toThrow(RangeError);
  });
});

describe("presentValue", () => {
  it("computes emi * n when r is 0", () => {
    expect(presentValue(5000, 0, 12)).toBe(60_000);
  });

  it("recovers principal for EMI computed at the same rate", () => {
    const principal = 250_000;
    const annualRate = 13.25;
    const months = 48;
    const emi = emiFor(principal, annualRate, months);
    expect(presentValue(emi, annualRate / 100 / 12, months)).toBeCloseTo(
      principal,
      6,
    );
  });
});

describe("monthlyIrr and trueApr", () => {
  it("round-trips a fee-free loan back to the stated annual rate", () => {
    const principal = 300_000;
    const annualRate = 11.5;
    const months = 36;
    const emi = emiFor(principal, annualRate, months);

    const r = monthlyIrr(principal, emi, months);
    expect(r).not.toBeNull();
    expect(r! * 12 * 100).toBeCloseTo(annualRate, 5);

    const apr = trueApr(principal, emi, months);
    expect(apr).not.toBeNull();
    expect(apr![0]).toBeCloseTo(annualRate, 5);
    expect(apr![1]).toBeCloseTo((Math.pow(1 + r!, 12) - 1) * 100, 5);
  });

  it("returns 0% APR when total repaid exactly equals net received", () => {
    const apr = trueApr(120_000, 10_000, 12);
    expect(apr).not.toBeNull();
    expect(apr![0]).toBeCloseTo(0, 6);
    expect(apr![1]).toBeCloseTo(0, 6);
  });

  it("returns null for non-positive inputs", () => {
    expect(monthlyIrr(0, 1000, 12)).toBeNull();
    expect(monthlyIrr(-100, 1000, 12)).toBeNull();
    expect(monthlyIrr(10_000, 0, 12)).toBeNull();
    expect(monthlyIrr(10_000, -500, 12)).toBeNull();
    expect(monthlyIrr(10_000, 1000, 0)).toBeNull();
    expect(monthlyIrr(10_000, 1000, -6)).toBeNull();
    expect(trueApr(0, 1000, 12)).toBeNull();
  });

  it("returns null when total repayment is less than net received", () => {
    expect(monthlyIrr(50_000, 4_000, 12)).toBeNull();
    expect(trueApr(50_000, 4_000, 12)).toBeNull();
  });

  it("returns null when monthly IRR exceeds 100% (PV at r=1 still > net)", () => {
    // At r=1 (100%/mo), PV of 12 EMIs of 1000 is ~999.76 > 500
    expect(monthlyIrr(500, 1000, 12)).toBeNull();
    expect(trueApr(500, 1000, 12)).toBeNull();
  });
});
