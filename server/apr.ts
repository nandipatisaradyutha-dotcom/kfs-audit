/**
 * Deterministic loan maths for EMI, monthly IRR, and APR.
 *
 * Assumptions:
 * - Upfront fees are paid or deducted at disbursal.
 * - Equal monthly EMIs.
 * - First EMI is due one month after disbursal.
 */

const BISECTION_ITERATIONS = 200;

/**
 * Standard reducing-balance EMI.
 * Throws RangeError when months <= 0 or principal <= 0.
 */
export function emiFor(
  principal: number,
  annualRatePercent: number,
  months: number,
): number {
  if (months <= 0 || principal <= 0) {
    throw new RangeError("principal and months must be greater than 0");
  }
  const r = annualRatePercent / 100 / 12;
  if (r === 0) {
    return principal / months;
  }
  const factor = Math.pow(1 + r, months);
  return (principal * r * factor) / (factor - 1);
}

/**
 * Present value of `n` equal monthly payments `emi` discounted at monthly rate `r`.
 */
export function presentValue(emi: number, r: number, n: number): number {
  if (r === 0) {
    return emi * n;
  }
  return (emi * (1 - Math.pow(1 + r, -n))) / r;
}

/**
 * Solves for monthly IRR `r` in [0, 1] where presentValue(emi, r, months) == netReceived.
 * Returns null if any input <= 0, total repaid < netReceived, or PV at r=1 is still > netReceived.
 */
export function monthlyIrr(
  netReceived: number,
  emi: number,
  months: number,
): number | null {
  if (
    !Number.isFinite(netReceived) ||
    !Number.isFinite(emi) ||
    !Number.isFinite(months) ||
    netReceived <= 0 ||
    emi <= 0 ||
    months <= 0
  ) {
    return null;
  }
  if (emi * months < netReceived) {
    return null;
  }
  if (presentValue(emi, 1, months) > netReceived) {
    return null;
  }

  let lo = 0;
  let hi = 1;
  for (let i = 0; i < BISECTION_ITERATIONS; i++) {
    const mid = (lo + hi) / 2;
    if (presentValue(emi, mid, months) > netReceived) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

/**
 * Returns [nominalTrueAprPercent, effectiveAnnualRatePercent] or null.
 * - nominal true APR = r * 12 * 100
 * - effective annual rate = ((1 + r)^12 - 1) * 100
 */
export function trueApr(
  netReceived: number,
  emi: number,
  months: number,
): [number, number] | null {
  const r = monthlyIrr(netReceived, emi, months);
  if (r === null) {
    return null;
  }
  const nominal = r * 12 * 100;
  const effective = (Math.pow(1 + r, 12) - 1) * 100;
  return [nominal, effective];
}
