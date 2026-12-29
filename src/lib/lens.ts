/**
 * Pure geometry and red_flag audit data helpers for the Loan Lens hero.
 * All numbers come directly from the red_flag sample terms via server/audit.ts.
 */

import { audit } from "../../server/audit.ts";
import { SAMPLE_TERMS } from "../../server/samples.ts";

export interface LensPoint {
  x: number;
  y: number;
}

export interface LensRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const LENS_VIEWBOX_WIDTH = 480;
export const LENS_VIEWBOX_HEIGHT = 336;
export const LENS_RADIUS = 86;
export const LENS_RING_STROKE = 8;
export const LENS_OUTER_RADIUS = LENS_RADIUS + LENS_RING_STROKE / 2;
export const LENS_HANDLE_LENGTH = 26;
export const LENS_HANDLE_STROKE = 16;
export const LENS_HANDLE_HALF_WIDTH = LENS_HANDLE_STROKE / 2;
export const OFFER_AMOUNT_CLEARANCE = 4;

export const NOTE_BOUNDS = {
  x: 12,
  y: 12,
  width: 456,
  height: 312,
  rx: 22,
} as const;

// Left 55% holds all printed offer copy; right 45% stays quiet banknote pattern at rest
export const OFFER_ZONE_SPLIT_X = NOTE_BOUNDS.x + NOTE_BOUNDS.width * 0.55;
export const OFFER_TEXT_LEFT_X = 36;
export const OFFER_TEXT_MAX_X = 248;

export const LENS_Y = {
  lender: 54,
  principal: 102,
  rate: 152,
  emi: 190,
  caption: 294,
} as const;

// Bounding box of the printed loan amount "₹50,000" (used for clearance clamping & tests)
export const OFFER_AMOUNT_BOUNDS: Readonly<LensRect> = {
  x: OFFER_TEXT_LEFT_X,
  y: 66,
  width: 184,
  height: 44,
};

export const LENS_INTRO_DURATION_MS = 2200;
export const LENS_REST_POINT: LensPoint = { x: 368, y: 168 };
export const LENS_INTRO_START_POINT: LensPoint = { x: 368, y: 128 };

// Cubic Bezier control points from left side (slider = 0) curving below ₹50,000 to rest on right (slider = 1)
export const LENS_PATH_CONTROL_POINTS: readonly [
  LensPoint,
  LensPoint,
  LensPoint,
  LensPoint,
] = [
  { x: 102, y: 212 },
  { x: 205, y: 224 },
  { x: 318, y: 214 },
  LENS_REST_POINT,
];

export const RED_FLAG_LENS_AUDIT = audit(SAMPLE_TERMS.red_flag);

/**
 * Shortest distance from a point to an axis-aligned rectangle (0 if inside).
 */
export function pointToRectDistance(point: LensPoint, rect: LensRect): number {
  const closestX = Math.min(Math.max(point.x, rect.x), rect.x + rect.width);
  const closestY = Math.min(Math.max(point.y, rect.y), rect.y + rect.height);
  return Math.hypot(point.x - closestX, point.y - closestY);
}

/**
 * Clear space between the outer edge of a circle and a rectangle (negative if overlapping).
 */
export function lensClearanceToRect(
  center: LensPoint,
  radius: number,
  rect: LensRect,
): number {
  return pointToRectDistance(center, rect) - radius;
}

/**
 * Checks whether a lens circle (including its outer ring) overlaps a rectangle.
 */
export function lensOverlapsRect(
  center: LensPoint,
  radius: number,
  rect: LensRect,
): boolean {
  return lensClearanceToRect(center, radius, rect) < 0;
}

/**
 * Checks whether the entire outer ring of the lens sits inside NOTE_BOUNDS.
 */
export function isLensInsideNote(
  center: LensPoint,
  outerRadius = LENS_OUTER_RADIUS,
): boolean {
  return (
    center.x - outerRadius >= NOTE_BOUNDS.x - 1e-6 &&
    center.x + outerRadius <= NOTE_BOUNDS.x + NOTE_BOUNDS.width + 1e-6 &&
    center.y - outerRadius >= NOTE_BOUNDS.y - 1e-6 &&
    center.y + outerRadius <= NOTE_BOUNDS.y + NOTE_BOUNDS.height + 1e-6
  );
}

/**
 * Computes the handle centerline endpoints, clamped neatly inside the note bounds.
 */
export function lensHandleSegment(center: LensPoint): {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
} {
  const angle = Math.SQRT1_2;
  const startDist = LENS_RADIUS + LENS_RING_STROKE / 2;
  const endDist = startDist + LENS_HANDLE_LENGTH;
  const maxX = NOTE_BOUNDS.x + NOTE_BOUNDS.width - 14;
  const maxY = NOTE_BOUNDS.y + NOTE_BOUNDS.height - 14;
  return {
    x1: Math.min(maxX, center.x + startDist * angle),
    y1: Math.min(maxY, center.y + startDist * angle),
    x2: Math.min(maxX, center.x + endDist * angle),
    y2: Math.min(maxY, center.y + endDist * angle),
  };
}

/**
 * Computes minimum distance between a line segment (handle) and an axis-aligned rectangle.
 */
export function segmentToRectDistance(
  p1: LensPoint,
  p2: LensPoint,
  rect: LensRect,
): number {
  const steps = 24;
  let minDist = Infinity;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p: LensPoint = {
      x: p1.x + (p2.x - p1.x) * t,
      y: p1.y + (p2.y - p1.y) * t,
    };
    const d = pointToRectDistance(p, rect);
    if (d < minDist) minDist = d;
  }
  return minDist;
}

/**
 * Clamps a lens center so:
 * 1) The entire outer ring stays inside NOTE_BOUNDS.
 * 2) The outer edge of the ring stays at least OFFER_AMOUNT_CLEARANCE units away
 *    from OFFER_AMOUNT_BOUNDS, sliding smoothly around the bottom-right curve when dragged.
 */
export function clampLensPoint(x: number, y: number): LensPoint {
  const minX = NOTE_BOUNDS.x + LENS_OUTER_RADIUS;
  const maxX = NOTE_BOUNDS.x + NOTE_BOUNDS.width - LENS_OUTER_RADIUS;
  const minY = NOTE_BOUNDS.y + LENS_OUTER_RADIUS;
  const maxY = NOTE_BOUNDS.y + NOTE_BOUNDS.height - LENS_OUTER_RADIUS;

  let cx = Math.min(Math.max(x, minX), maxX);
  let cy = Math.min(Math.max(y, minY), maxY);

  const minDist = LENS_OUTER_RADIUS + OFFER_AMOUNT_CLEARANCE;
  const rectLeft = OFFER_AMOUNT_BOUNDS.x;
  const rectRight = OFFER_AMOUNT_BOUNDS.x + OFFER_AMOUNT_BOUNDS.width;
  const rectTop = OFFER_AMOUNT_BOUNDS.y;
  const rectBottom = OFFER_AMOUNT_BOUNDS.y + OFFER_AMOUNT_BOUNDS.height;

  const closestX = Math.min(Math.max(cx, rectLeft), rectRight);
  const closestY = Math.min(Math.max(cy, rectTop), rectBottom);
  const dx = cx - closestX;
  const dy = cy - closestY;
  const distSq = dx * dx + dy * dy;

  if (distSq < minDist * minDist) {
    // Bottom-right corner quadrant: project radially outward for smooth C1 sliding
    if (cx > rectRight && cy > rectBottom) {
      const len = Math.hypot(dx, dy);
      cx = Math.min(Math.max(rectRight + (dx / len) * minDist, minX), maxX);
      cy = Math.min(Math.max(rectBottom + (dy / len) * minDist, minY), maxY);
    } else {
      // Otherwise push to the nearest reachable edge (below or right of the amount)
      const downY = rectBottom + minDist;
      const rightX = rectRight + minDist;
      const canGoDown = downY <= maxY;
      const canGoRight = rightX <= maxX;

      if (canGoDown && canGoRight) {
        const distToRight = rightX - cx;
        const distToDown = downY - cy;
        if (distToRight < distToDown && cy <= rectBottom + 1e-6) {
          cx = rightX;
        } else {
          cy = downY;
        }
      } else if (canGoDown) {
        cy = downY;
      } else if (canGoRight) {
        cx = rightX;
      }
    }

    // Safety fallback if numeric rounding left us slightly inside minDist
    if (lensClearanceToRect({ x: cx, y: cy }, LENS_OUTER_RADIUS, OFFER_AMOUNT_BOUNDS) < OFFER_AMOUNT_CLEARANCE) {
      const safeDown = Math.min(rectBottom + minDist, maxY);
      const safeRight = Math.min(rectRight + minDist, maxX);
      if (rectTop <= cy && cy <= rectBottom && safeRight - cx <= safeDown - cy) {
        cx = safeRight;
      } else {
        cy = safeDown;
      }
    }
  }

  return { x: cx, y: cy };
}

export function easeInOutCubic(t: number): number {
  const clamped = Math.min(Math.max(t, 0), 1);
  return clamped < 0.5
    ? 4 * clamped * clamped * clamped
    : 1 - Math.pow(-2 * clamped + 2, 3) / 2;
}

/**
 * Evaluates the slider path from left (progress = 0) curving smoothly below ₹50,000
 * to the resting spot on the right (progress = 1).
 */
export function pointAlongLensPath(progress: number): LensPoint {
  const t = Math.min(Math.max(progress, 0), 1);
  if (t === 1) return { ...LENS_REST_POINT };
  const [p0, p1, p2, p3] = LENS_PATH_CONTROL_POINTS;
  const mt = 1 - t;
  const x =
    mt * mt * mt * p0.x +
    3 * mt * mt * t * p1.x +
    3 * mt * t * t * p2.x +
    t * t * t * p3.x;
  const y =
    mt * mt * mt * p0.y +
    3 * mt * mt * t * p1.y +
    3 * mt * t * t * p2.y +
    t * t * t * p3.y;
  return clampLensPoint(x, y);
}

/**
 * Maps a lens point's horizontal position back to a 0–100 slider value matching left-to-right motion.
 */
export function sliderValueForPoint(point: LensPoint): number {
  const startX = LENS_PATH_CONTROL_POINTS[0].x;
  const endX = LENS_REST_POINT.x;
  if (endX <= startX) return 100;
  const ratio = (point.x - startX) / (endX - startX);
  return Math.round(Math.min(Math.max(ratio, 0), 1) * 100);
}

/**
 * Computes the one-shot intro movement strictly inside the right 45% quiet zone and note bounds.
 */
export function introSweepPoint(elapsedFraction: number): LensPoint {
  const eased = easeInOutCubic(elapsedFraction);
  const arcOffset = Math.sin(eased * Math.PI) * 8;
  return clampLensPoint(
    LENS_INTRO_START_POINT.x +
      (LENS_REST_POINT.x - LENS_INTRO_START_POINT.x) * eased +
      arcOffset,
    LENS_INTRO_START_POINT.y +
      (LENS_REST_POINT.y - LENS_INTRO_START_POINT.y) * eased,
  );
}

/**
 * Inner visible edge of the pale-gold lens ring (centerline radius minus half stroke width).
 */
export const LENS_INNER_RING_RADIUS = LENS_RADIUS - LENS_RING_STROKE / 2;
export const LENS_TEXT_INNER_MARGIN = 6;

/**
 * Shared layout for the vertically centred truth text stack inside the lens.
 * Supporting lines are 14.8 viewBox units (11.04px on a 390px phone) in EN/HI
 * and 14.2 viewBox units (10.59px on a 390px phone) in TE so Telugu's wider
 * "84.41% నిజమైన APR" clears the inner ring by >= 6 units on both sides.
 */
export const LENS_TRUTH_LAYOUT = {
  bigFontSize: 30,
  smallFontSizeByLang: {
    en: 14.8,
    hi: 14.8,
    te: 14.2,
  },
  y: {
    labelLine1: -46,
    labelLine2: -30,
    amount: -2,
    apr: 17,
    feesLine1: 36,
    feesLine2: 52,
  },
} as const;

/**
 * Maximum allowed horizontal text width inside the inner ring at a line's top and bottom edges,
 * leaving at least `margin` viewBox units clear on both sides.
 */
export function maxLineWidthInLens(
  yTop: number,
  yBottom: number,
  innerRadius = LENS_INNER_RING_RADIUS,
  margin = LENS_TEXT_INNER_MARGIN,
): number {
  const extremeY = Math.max(Math.abs(yTop), Math.abs(yBottom));
  if (extremeY >= innerRadius) return 0;
  return 2 * Math.max(0, Math.sqrt(innerRadius * innerRadius - extremeY * extremeY) - margin);
}

/**
 * Generous character-width estimate for SVG text across Latin, Devanagari, and Telugu scripts.
 */
export function estimateSvgTextWidth(
  text: string,
  fontSize: number,
  fontWeight = 600,
): number {
  const weightScale = fontWeight >= 700 ? 1.06 : 1.0;
  let units = 0;
  for (const ch of text) {
    if (ch === " ") units += 0.29;
    else if (/[.,:]/.test(ch)) units += 0.29;
    else if (/[iljtfrI]/.test(ch)) units += 0.38;
    else if (/[MWm]/.test(ch)) units += 0.88;
    else if (/[A-Z₹%]/.test(ch)) units += 0.7;
    else if (/[0-9]/.test(ch)) units += 0.62;
    else if (/[\u0900-\u097F]/.test(ch)) {
      if (/[\u0901-\u0903\u093C\u0941-\u094D\u0951-\u0954]/.test(ch)) units += 0.1;
      else if (/[\u093E-\u0940\u094B-\u094C]/.test(ch)) units += 0.36;
      else units += 0.7;
    } else if (/[\u0C00-\u0C7F]/.test(ch)) {
      if (/[\u0C01-\u0C03\u0C3E-\u0C56]/.test(ch)) units += 0.28;
      else units += 0.74;
    } else {
      units += 0.58;
    }
  }
  return units * fontSize * weightScale;
}

/**
 * Splits translated text at a single space into two short balanced lines (never inside a word).
 * For "top" (upper half of circle), prefers line 1 <= line 2; for "bottom", prefers line 1 >= line 2.
 */
export function splitBalancedLines(
  text: string,
  half: "top" | "bottom",
): [string, string] | [string] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [text.trim()];

  let best: [string, string] = [words[0], words.slice(1).join(" ")];
  let bestScore = Infinity;

  for (let i = 1; i < words.length; i++) {
    const left = words.slice(0, i).join(" ");
    const right = words.slice(i).join(" ");
    const wLeft = estimateSvgTextWidth(left, 1);
    const wRight = estimateSvgTextWidth(right, 1);
    const maxLine = Math.max(wLeft, wRight);
    const shapePenalty =
      half === "top"
        ? wLeft <= wRight
          ? 0
          : 100
        : wLeft >= wRight
          ? 0
          : 100;
    const score = shapePenalty + maxLine * 10 + Math.abs(wLeft - wRight);
    if (score < bestScore) {
      bestScore = score;
      best = [left, right];
    }
  }

  return best;
}

/**
 * Wraps text into short lines for SVG <tspan> rendering without shrinking or condensing letters.
 */
export function wrapSvgLines(text: string, maxChars: number): string[] {
  const words = text.trim().split(/\s+/);
  if (words.length <= 1) return [text];

  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Estimates whether a line needs SVG textLength adjustment (retained for utility compatibility).
 */
export function truthLineTextLength(
  text: string,
  fontSize: number,
  maxWidth = 122,
): number | undefined {
  const estimatedWidth = [...text].reduce((sum, ch) => {
    if (ch === " ") return sum + fontSize * 0.28;
    if (/[\u0900-\u097F\u0C00-\u0C7F]/.test(ch)) return sum + fontSize * 0.56;
    if (/[A-Z₹%]/.test(ch)) return sum + fontSize * 0.62;
    if (/[0-9]/.test(ch)) return sum + fontSize * 0.56;
    return sum + fontSize * 0.48;
  }, 0);
  return estimatedWidth > maxWidth ? maxWidth : undefined;
}
