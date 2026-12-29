import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AuditInputCard } from "../src/components/AuditInputCard.tsx";
import { ExplanationCard } from "../src/components/ExplanationCard.tsx";
import { ScanOverlay } from "../src/components/ScanOverlay.tsx";
import en from "../src/i18n/en.json";
import hi from "../src/i18n/hi.json";
import te from "../src/i18n/te.json";
import {
  buildCoachRequestMessages,
  formatDocumentKind,
  formatFindingMessage,
  formatInr,
  formatPercent,
  isMatchingSampleText,
  mapApiErrorCode,
} from "../src/lib/format.ts";
import {
  applyBurnedCovers,
  computeResizedDimensions,
  moveCoverRect,
  normalizeCoverRect,
  resizeCoverRect,
  resolveCoverBurnOutcome,
  type PreparedImage,
} from "../src/lib/imagePrep.ts";
import {
  isActiveCoachRequest,
  prepareCoachTurnsForSend,
  resolveCoachAbort,
} from "../src/components/CoachCard.tsx";
import { PhotoCoverCanvas } from "../src/components/PhotoCoverCanvas.tsx";
import { LoanLens } from "../src/components/LoanLens.tsx";
import {
  LENS_HANDLE_HALF_WIDTH,
  LENS_INNER_RING_RADIUS,
  LENS_INTRO_START_POINT,
  LENS_OUTER_RADIUS,
  LENS_PATH_CONTROL_POINTS,
  LENS_RADIUS,
  LENS_REST_POINT,
  LENS_TEXT_INNER_MARGIN,
  LENS_TRUTH_LAYOUT,
  LENS_VIEWBOX_HEIGHT,
  LENS_VIEWBOX_WIDTH,
  NOTE_BOUNDS,
  OFFER_AMOUNT_BOUNDS,
  OFFER_AMOUNT_CLEARANCE,
  OFFER_ZONE_SPLIT_X,
  RED_FLAG_LENS_AUDIT,
  clampLensPoint,
  estimateSvgTextWidth,
  introSweepPoint,
  isLensInsideNote,
  lensClearanceToRect,
  lensHandleSegment,
  maxLineWidthInLens,
  pointAlongLensPath,
  segmentToRectDistance,
  sliderValueForPoint,
  splitBalancedLines,
  truthLineTextLength,
} from "../src/lib/lens.ts";
import {
  buildBargainMessage,
  buildWhatsAppUrl,
  canShowBargainMode,
  computeBargainResult,
  extractBargainFees,
  feeStepFor,
  initialFeeAmounts,
  snapFeeSliderValue,
} from "../src/lib/bargain.ts";
import { audit } from "../server/audit.ts";
import { trueApr } from "../server/apr.ts";
import { SAMPLES, SAMPLE_TERMS } from "../server/samples.ts";

const ALL_FINDING_CODES = [
  "CANNOT_COMPUTE",
  "APR_NOT_STATED",
  "APR_UNDERSTATED",
  "APR_MATCHES",
  "FEES_RAISE_COST",
  "VERY_HIGH_APR",
  "MONTHLY_RATE_SHOWN",
  "HIGH_UPFRONT_FEES",
  "INSURANCE_ADDED",
  "EMI_MISMATCH",
  "MISSING_FIELD",
  "NUMBERS_MASKED",
];

describe("Indian formatting helpers", () => {
  it("formats rupees with Indian digit grouping", () => {
    expect(formatInr(300000)).toBe("₹3,00,000");
    expect(formatInr(42501)).toBe("₹42,501");
    expect(formatInr(53556)).toBe("₹53,556");
    expect(formatInr(null)).toBe(en.numbers.notAvailable);
  });

  it("formats percentages to 2 decimal places", () => {
    expect(formatPercent(12.2)).toBe("12.20%");
    expect(formatPercent(84.41)).toBe("84.41%");
    expect(formatPercent(null)).toBe(en.numbers.notAvailable);
  });

  it("translates finding codes and localizes rupee parameters", () => {
    expect(
      formatFindingMessage("HIGH_UPFRONT_FEES", {
        fees: "7,499",
        share: "15.00",
        limit: "3.00",
      }),
    ).toContain("₹7,499");

    expect(
      formatFindingMessage("MISSING_FIELD", { field: "cooling_off_days" }),
    ).toContain("cooling-off period");
  });
});

describe("image resizing helper", () => {
  it("shrinks landscape and portrait photos to max 1600 px on the longest side", () => {
    expect(computeResizedDimensions(3200, 1600)).toEqual({
      width: 1600,
      height: 800,
    });
    expect(computeResizedDimensions(1800, 3600)).toEqual({
      width: 800,
      height: 1600,
    });
  });

  it("never upscales images already within 1600 px", () => {
    expect(computeResizedDimensions(1200, 900)).toEqual({
      width: 1200,
      height: 900,
    });
  });

  it("normalizes, clamps, moves, and resizes cover rectangles cleanly", () => {
    // Dragging right-to-left and bottom-to-top
    expect(normalizeCoverRect(0.8, 0.7, 0.2, 0.3)).toEqual({
      x: 0.2,
      y: 0.3,
      width: 0.6000000000000001,
      height: 0.39999999999999997,
    });

    // Rejects tiny accidental taps
    expect(normalizeCoverRect(0.5, 0.5, 0.505, 0.505)).toBeNull();

    // Clamps out-of-bounds drag coordinates to [0, 1]
    const clamped = normalizeCoverRect(-0.2, -0.1, 1.4, 0.5);
    expect(clamped?.x).toBe(0);
    expect(clamped?.y).toBe(0);
    expect(clamped?.width).toBe(1);
    expect(clamped?.height).toBe(0.5);

    // Moves and stays inside image bounds
    expect(moveCoverRect({ x: 0.8, y: 0.9, width: 0.2, height: 0.1 }, 0.3, 0.3)).toEqual({
      x: 0.8,
      y: 0.9,
      width: 0.2,
      height: 0.1,
    });

    // Resizes respecting minimum size and image bounds
    expect(resizeCoverRect({ x: 0.7, y: 0.7, width: 0.2, height: 0.1 }, 0.5, -0.2)).toEqual({
      x: 0.7,
      y: 0.7,
      width: 0.30000000000000004,
      height: 0.03,
    });
  });
});

describe("en.json coverage and CSP safety", () => {
  it("defines a message and explanation for every audit finding code", () => {
    const messages = en.findings.messages as Record<string, string>;
    const explanations = en.findings.explanations as Record<string, string>;

    for (const code of ALL_FINDING_CODES) {
      expect(messages[code], `missing message for ${code}`).toBeTruthy();
      expect(
        explanations[code],
        `missing explanation for ${code}`,
      ).toBeTruthy();
    }
  });

  it("contains required exact disclaimers and notes", () => {
    expect(en.input.photoPrivacyWarning).toBe(
      "Use sample or covered documents only. Gemini's free tier may use what you send to improve Google's products.",
    );
    expect(en.verdict.rulesNote).toBe(
      "These are this app's rules of thumb, not RBI limits.",
    );
    expect(en.verdict.savedNote).toBe("Saved Gemini 4 result for this sample");
    expect(en.footer.disclaimer).toBe(
      "Not financial advice. Nothing is stored. Sample documents are fictional.",
    );
  });

  it("uses no inline style attributes and no capture attribute in src/", () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(tsx|ts)$/.test(entry.name)) srcFiles.push(full);
      }
    };
    walk(path.resolve(process.cwd(), "src"));

    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf-8");
      expect(content, `inline style found in ${file}`).not.toMatch(
        /\bstyle=\{\{/,
      );
      expect(
        content,
        `dangerouslySetInnerHTML found in ${file}`,
      ).not.toContain("dangerouslySetInnerHTML");
      const inputTags = content.match(/<input\b[\s\S]*?>/g) ?? [];
      for (const tag of inputTags) {
        expect(tag, `capture attribute found on input in ${file}`).not.toMatch(
          /\bcapture(?:\s*=|\s|\/?>)/,
        );
      }
    }
  });

  it("ships no Markdown (.md) files inside public/", () => {
    const publicDir = path.resolve(process.cwd(), "public");
    if (!fs.existsSync(publicDir)) return;

    const mdFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.toLowerCase().endsWith(".md")) mdFiles.push(full);
      }
    };
    walk(publicDir);

    expect(mdFiles).toEqual([]);
  });
});

describe("regression fixes", () => {
  it("sets package.json name, version, and Vite 8 compatible esbuild version", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf-8"),
    ) as {
      name: string;
      version: string;
      devDependencies: Record<string, string>;
    };

    expect(pkg.name).toBe("kfs-audit");
    expect(pkg.version).toBe("1.0.0");
    expect(pkg.devDependencies.esbuild).toBe("^0.28.0");
  });

  it("drops empty assistant messages, strips saved flags, and truncates coach messages to 2000 characters", () => {
    const longText = "a".repeat(2500);
    const result = buildCoachRequestMessages(
      [
        { role: "user", text: "First question" },
        { role: "assistant", text: "" },
        { role: "assistant", text: "   \n  " },
        { role: "assistant", text: longText, saved: true } as {
          role: "assistant";
          text: string;
        },
      ],
      "b".repeat(2100),
    );

    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ role: "user", text: "First question" });
    expect(result[1].role).toBe("assistant");
    expect(result[1].text).toHaveLength(2000);
    expect("saved" in result[1]).toBe(false);
    expect(result[2].role).toBe("user");
    expect(result[2].text).toHaveLength(2000);
  });

  it("maps ai_unavailable and rate_limited error codes in en, hi, and te", () => {
    for (const dict of [en, hi, te]) {
      expect(
        mapApiErrorCode("ai_unavailable", "raw server detail", dict.errors),
      ).toBe(dict.errors.generic);
      expect(
        mapApiErrorCode("rate_limited", "raw server detail", dict.errors),
      ).toBe(dict.errors.rateLimited);
      expect(
        mapApiErrorCode("ai_unavailable", "raw server detail", {
          aiTimeout: dict.coach.errorTimeout,
          aiRateLimit: dict.coach.errorRateLimit,
          aiBusy: dict.coach.errorBusy,
          rateLimited: dict.errors.rateLimited,
          generic: dict.coach.errorGeneric,
        }),
      ).toBe(dict.coach.errorGeneric);
    }

    expect(en.errors.rateLimited).toBe(
      "Too many requests. Please try again in a minute.",
    );
    expect(hi.errors.rateLimited).toBe(
      "बहुत ज़्यादा अनुरोध हो गए। कृपया एक मिनट बाद फिर कोशिश करें।",
    );
    expect(te.errors.rateLimited).toBe(
      "చాలా ఎక్కువ అభ్యర్థనలు వచ్చాయి. దయచేసి ఒక నిమిషం తర్వాత మళ్లీ ప్రయత్నించండి.",
    );
  });

  it("translates known document_kind values and preserves unknown values", () => {
    expect(formatDocumentKind("kfs", "en")).toBe("Key Fact Statement");
    expect(formatDocumentKind(" KFS ", "hi")).toBe("Key Fact Statement");
    expect(formatDocumentKind("kfs", "te")).toBe("Key Fact Statement");

    expect(formatDocumentKind("Sanction Letter", "en")).toBe("Sanction letter");
    expect(formatDocumentKind("sanction letter", "hi")).toBe("सैंक्शन लेटर");
    expect(formatDocumentKind("sanction letter", "te")).toBe("శాంక్షన్ లెటర్");

    expect(formatDocumentKind("Loan App Offer", "en")).toBe("Loan-app offer");
    expect(formatDocumentKind("loan app offer", "hi")).toBe("लोन-ऐप ऑफ़र");
    expect(formatDocumentKind("loan app offer", "te")).toBe("లోన్-యాప్ ఆఫర్");

    expect(formatDocumentKind("other", "en")).toBe(en.verdict.unknownDoc);
    expect(formatDocumentKind("other", "hi")).toBe(hi.verdict.unknownDoc);
    expect(formatDocumentKind("other", "te")).toBe(te.verdict.unknownDoc);
    expect(formatDocumentKind(null, "en")).toBe(en.verdict.unknownDoc);
    expect(formatDocumentKind("   ", "te")).toBe(te.verdict.unknownDoc);

    expect(formatDocumentKind("Top-up Agreement", "hi")).toBe(
      "Top-up Agreement",
    );
  });
});

describe("Loan Lens hero", () => {
  it("derives all offer and truth figures from red_flag sample terms via audit()", () => {
    const { terms, numbers } = RED_FLAG_LENS_AUDIT;
    expect(terms.lender_name).toBe("RupeeLeaf Demo App");
    expect(formatInr(terms.principal)).toBe("₹50,000");
    expect(formatInr(numbers.net_disbursed)).toBe("₹42,501");
    expect(formatPercent(numbers.true_apr_percent)).toBe("84.41%");
    expect(formatInr(numbers.upfront_fees)).toBe("₹7,499");
    expect(formatInr(numbers.emi_used)).toBe("₹8,926");
    expect(terms.tenure_months).toBe(6);
  });

  it("uses the updated viewBox and lens radius and clamps points inside the note", () => {
    expect(LENS_VIEWBOX_WIDTH).toBe(480);
    expect(LENS_VIEWBOX_HEIGHT).toBe(336);
    expect(LENS_RADIUS).toBe(86);
    expect((LENS_RADIUS * 2) / NOTE_BOUNDS.width).toBeLessThanOrEqual(0.42);
    expect((LENS_OUTER_RADIUS * 2) / NOTE_BOUNDS.width).toBeLessThanOrEqual(0.42);

    const clampedLow = clampLensPoint(-50, -10);
    expect(isLensInsideNote(clampedLow)).toBe(true);
    expect(
      lensClearanceToRect(clampedLow, LENS_OUTER_RADIUS, OFFER_AMOUNT_BOUNDS),
    ).toBeGreaterThanOrEqual(OFFER_AMOUNT_CLEARANCE);

    const clampedHigh = clampLensPoint(999, 999);
    expect(clampedHigh).toEqual({
      x: NOTE_BOUNDS.x + NOTE_BOUNDS.width - LENS_OUTER_RADIUS,
      y: NOTE_BOUNDS.y + NOTE_BOUNDS.height - LENS_OUTER_RADIUS,
    });
  });

  it("maps slider far right (100) to the resting spot and moves monotonically left-to-right", () => {
    expect(pointAlongLensPath(1)).toEqual(LENS_REST_POINT);
    expect(pointAlongLensPath(0)).toEqual(LENS_PATH_CONTROL_POINTS[0]);
    expect(sliderValueForPoint(LENS_REST_POINT)).toBe(100);
    expect(sliderValueForPoint(LENS_PATH_CONTROL_POINTS[0])).toBe(0);

    let prev = pointAlongLensPath(0);
    for (let value = 1; value <= 100; value++) {
      const curr = pointAlongLensPath(value / 100);
      expect(curr.x).toBeGreaterThan(prev.x);
      prev = curr;
    }
  });

  it("keeps the ring and handle >= 4 units clear of ₹50,000 and inside the note across dense slider, intro, and drag grids in en, hi, and te", () => {
    const checkPointClearance = (point: { x: number; y: number }, label: string) => {
      expect(isLensInsideNote(point), `${label} ring outside note`).toBe(true);
      expect(
        lensClearanceToRect(point, LENS_OUTER_RADIUS, OFFER_AMOUNT_BOUNDS),
        `${label} ring too close to loan amount`,
      ).toBeGreaterThanOrEqual(OFFER_AMOUNT_CLEARANCE - 1e-6);

      const handle = lensHandleSegment(point);
      const handleClearance =
        segmentToRectDistance(
          { x: handle.x1, y: handle.y1 },
          { x: handle.x2, y: handle.y2 },
          OFFER_AMOUNT_BOUNDS,
        ) - LENS_HANDLE_HALF_WIDTH;
      expect(
        handleClearance,
        `${label} handle too close to loan amount`,
      ).toBeGreaterThanOrEqual(OFFER_AMOUNT_CLEARANCE - 1e-6);
    };

    // Dense slider path (0..200 steps)
    for (let i = 0; i <= 200; i++) {
      checkPointClearance(pointAlongLensPath(i / 200), `slider ${i / 200}`);
    }

    // Dense opening sweep (0..100 steps) strictly in right 45% quiet zone
    for (let i = 0; i <= 100; i++) {
      const pt = introSweepPoint(i / 100);
      checkPointClearance(pt, `intro ${i / 100}`);
      expect(pt.x - LENS_OUTER_RADIUS).toBeGreaterThan(OFFER_ZONE_SPLIT_X);
    }
    expect(introSweepPoint(0)).toEqual(LENS_INTRO_START_POINT);
    expect(introSweepPoint(1)).toEqual(LENS_REST_POINT);

    // Dense 2D drag grid across the entire SVG viewBox
    for (let gx = 0; gx <= LENS_VIEWBOX_WIDTH; gx += 12) {
      for (let gy = 0; gy <= LENS_VIEWBOX_HEIGHT; gy += 12) {
        const clamped = clampLensPoint(gx, gy);
        checkPointClearance(clamped, `drag (${gx},${gy})`);
      }
    }

    // Rendered component in all three languages keeps default slider at 100 (right end) and no text condensing
    for (const lang of ["en", "hi", "te"] as const) {
      const html = renderToStaticMarkup(
        createElement(LoanLens, {
          language: lang,
          isAuditing: false,
          onCheckMyLoan: () => {},
          onSeeOfferAudited: () => {},
        }),
      );
      expect(html).toContain('type="range"');
      expect(html).toContain('value="100"');
      expect(html).toContain("aria-valuetext=");
      expect(html).not.toContain("textLength=");
      expect(html).not.toContain("lengthAdjust=");
    }
  });

  it("fits every balanced truth line inside the inner ring with >= 6 units clear on both sides in en, hi, and te", () => {
    const dicts = { en, hi, te } as const;
    const netText = formatInr(RED_FLAG_LENS_AUDIT.numbers.net_disbursed);
    const aprFormatted = formatPercent(
      RED_FLAG_LENS_AUDIT.numbers.true_apr_percent,
    );
    const feesFormatted = formatInr(RED_FLAG_LENS_AUDIT.numbers.upfront_fees);

    for (const lang of ["en", "hi", "te"] as const) {
      const d = dicts[lang];
      const smallSize = LENS_TRUTH_LAYOUT.smallFontSizeByLang[lang];
      const bigSize = LENS_TRUTH_LAYOUT.bigFontSize;

      const labelLines = splitBalancedLines(d.lens.truthLabel, "top");
      const feesLines = splitBalancedLines(
        d.lens.truthFees.replace("{fees}", feesFormatted),
        "bottom",
      );
      const aprLine = d.lens.truthApr.replace("{apr}", aprFormatted);

      // Split strictly at a space, never inside a word
      expect(labelLines).toHaveLength(2);
      expect(labelLines.join(" ")).toBe(d.lens.truthLabel);
      expect(feesLines).toHaveLength(2);
      expect(feesLines.join(" ")).toBe(
        d.lens.truthFees.replace("{fees}", feesFormatted),
      );
      expect(bigSize).toBeGreaterThan(smallSize * 1.9);

      const lineChecks: Array<{
        name: string;
        text: string;
        baselineY: number;
        fontSize: number;
        fontWeight: number;
      }> = [
        {
          name: "label1",
          text: labelLines[0],
          baselineY: LENS_TRUTH_LAYOUT.y.labelLine1,
          fontSize: smallSize,
          fontWeight: 600,
        },
        {
          name: "label2",
          text: labelLines[1]!,
          baselineY: LENS_TRUTH_LAYOUT.y.labelLine2,
          fontSize: smallSize,
          fontWeight: 600,
        },
        {
          name: "amount",
          text: netText,
          baselineY: LENS_TRUTH_LAYOUT.y.amount,
          fontSize: bigSize,
          fontWeight: 800,
        },
        {
          name: "apr",
          text: aprLine,
          baselineY: LENS_TRUTH_LAYOUT.y.apr,
          fontSize: smallSize,
          fontWeight: 700,
        },
        {
          name: "fees1",
          text: feesLines[0],
          baselineY: LENS_TRUTH_LAYOUT.y.feesLine1,
          fontSize: smallSize,
          fontWeight: 500,
        },
        {
          name: "fees2",
          text: feesLines[1]!,
          baselineY: LENS_TRUTH_LAYOUT.y.feesLine2,
          fontSize: smallSize,
          fontWeight: 500,
        },
      ];

      for (const item of lineChecks) {
        const yTop = item.baselineY - item.fontSize * 0.78;
        const yBottom = item.baselineY + item.fontSize * 0.24;
        const available = maxLineWidthInLens(
          yTop,
          yBottom,
          LENS_INNER_RING_RADIUS,
          LENS_TEXT_INNER_MARGIN,
        );
        const estimated = estimateSvgTextWidth(
          item.text,
          item.fontSize,
          item.fontWeight,
        );
        expect(
          estimated,
          `${lang}.${item.name} ("${item.text}") exceeds inner ring chord at y=[${yTop.toFixed(1)}, ${yBottom.toFixed(1)}]`,
        ).toBeLessThanOrEqual(available);
      }

      // Whole text block is vertically centred inside the circle
      const blockTop = LENS_TRUTH_LAYOUT.y.labelLine1 - smallSize * 0.78;
      const blockBottom = LENS_TRUTH_LAYOUT.y.feesLine2 + smallSize * 0.24;
      expect(Math.abs((blockTop + blockBottom) / 2)).toBeLessThanOrEqual(1.5);

      // Rendered SVG includes split lines without textLength/lengthAdjust condensing
      const html = renderToStaticMarkup(
        createElement(LoanLens, {
          language: lang,
          isAuditing: false,
          onCheckMyLoan: () => {},
          onSeeOfferAudited: () => {},
        }),
      );
      expect(html).toContain(labelLines[0]);
      expect(html).toContain(labelLines[1]);
      expect(html).toContain(feesLines[0]);
      expect(html).toContain(feesLines[1]);
      expect(html).not.toContain("textLength=");
      expect(html).not.toContain("lengthAdjust=");
    }
  });

  it("caps long truth-layer lines in the utility helper without stretching short text", () => {
    expect(truthLineTextLength("What you really get", 13, 112)).toBe(112);
    expect(truthLineTextLength("₹7,499 ఫీజులుగా పోయింది", 12.5, 122)).toBe(122);
    expect(truthLineTextLength("Hi", 13, 112)).toBeUndefined();
  });

  it("renders accessible inline SVG with clipPath, touch-pan-y, reduced-motion handling, and natural truth text", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/LoanLens.tsx"),
      "utf-8",
    );
    expect(source).toContain('role="img"');
    expect(source).toContain("aria-label={svgAriaLabel}");
    expect(source).toContain("<clipPath id={lensClipId}>");
    expect(source).toContain("touch-pan-y");
    expect(source).toContain("prefers-reduced-motion: reduce");
    expect(source).toContain('type="range"');
    expect(source).toContain("useState(100)");
    expect(source).toContain("max-w-[520px]");
    expect(source).not.toContain("textLength");
    expect(source).not.toContain("lengthAdjust");
    expect(
      LENS_TRUTH_LAYOUT.smallFontSizeByLang.en * (358 / LENS_VIEWBOX_WIDTH),
    ).toBeGreaterThanOrEqual(11);
    expect(
      LENS_TRUTH_LAYOUT.smallFontSizeByLang.hi * (358 / LENS_VIEWBOX_WIDTH),
    ).toBeGreaterThanOrEqual(11);
    expect(source).toContain("splitBalancedLines");
    expect(source).toContain("#0E0E0F");
    expect(source).toContain("#D9BF8C");
    expect(source).not.toMatch(/\bstyle=\{\{/);
  });
});

describe("Bargain mode", () => {
  it("computes red_flag maths for all fees waived, one fee halved, and reset without mutating the audit", () => {
    const originalAudit = audit(SAMPLE_TERMS.red_flag);
    const snapshot = JSON.stringify(originalAudit);
    const fees = extractBargainFees(originalAudit.terms, {
      processingFee: en.bargain.processingFee,
      insurance: en.bargain.insurance,
    });

    expect(fees.map((f) => [f.name, f.originalAmount, f.step])).toEqual([
      ["Processing fee", 5000, 50],
      ["Insurance", 1500, 15],
      ["Platform fee", 999, 10],
    ]);
    expect(feeStepFor(40)).toBe(1);

    // All fees at 0
    const allZero = computeBargainResult(originalAudit, fees, {
      processing_fee: 0,
      insurance_charges: 0,
      other_0: 0,
    });
    const expectedNoFeeApr = trueApr(50000, 8926, 6);
    expect(expectedNoFeeApr).not.toBeNull();
    expect(allZero.allWaived).toBe(true);
    expect(allZero.hasChanges).toBe(true);
    expect(allZero.netDisbursed).toBe(50000);
    expect(allZero.savings).toBe(7499);
    expect(allZero.newApr).toBeCloseTo(
      Math.round((expectedNoFeeApr![0] + Number.EPSILON) * 100) / 100,
      2,
    );
    expect(allZero.newApr!).toBeLessThan(allZero.originalApr);

    // One fee halved (processing fee 5000 -> 2500)
    const halved = computeBargainResult(originalAudit, fees, {
      ...initialFeeAmounts(fees),
      processing_fee: 2500,
    });
    const expectedHalvedApr = trueApr(50000 - 4999, 8926, 6);
    expect(halved.allWaived).toBe(false);
    expect(halved.hasChanges).toBe(true);
    expect(halved.netDisbursed).toBe(45001);
    expect(halved.savings).toBe(2500);
    expect(halved.newApr).toBeCloseTo(
      Math.round((expectedHalvedApr![0] + Number.EPSILON) * 100) / 100,
      2,
    );
    expect(halved.changedFees).toEqual([
      {
        id: "processing_fee",
        name: "Processing fee",
        oldAmount: 5000,
        newAmount: 2500,
      },
    ]);

    // Reset back to original amounts
    const reset = computeBargainResult(
      originalAudit,
      fees,
      initialFeeAmounts(fees),
    );
    expect(reset.hasChanges).toBe(false);
    expect(reset.allWaived).toBe(false);
    expect(reset.savings).toBe(0);
    expect(reset.netDisbursed).toBe(originalAudit.numbers.net_disbursed);
    expect(reset.newApr).toBe(originalAudit.numbers.true_apr_percent);

    // Original audit and verdict are never mutated
    expect(JSON.stringify(originalAudit)).toBe(snapshot);
  });

  it("builds lender messages in en, hi, and te with only principal, changed fees, and APR", () => {
    const originalAudit = audit({
      ...SAMPLE_TERMS.red_flag,
      lender_name: "RupeeLeaf Demo App",
      grievance_contact: "officer@example.test 9876543210",
    });
    const fees = extractBargainFees(originalAudit.terms, {
      processingFee: en.bargain.processingFee,
      insurance: en.bargain.insurance,
    });
    const halved = computeBargainResult(originalAudit, fees, {
      ...initialFeeAmounts(fees),
      processing_fee: 2500,
      other_0: 0,
    });

    // Empty message when nothing changed
    expect(
      buildBargainMessage({
        language: "en",
        principal: 50000,
        oldApr: originalAudit.numbers.true_apr_percent!,
        newApr: originalAudit.numbers.true_apr_percent!,
        changedFees: [],
      }),
    ).toBe("");

    const enMessage = buildBargainMessage({
      language: "en",
      principal: 50000,
      oldApr: halved.originalApr,
      newApr: halved.newApr!,
      changedFees: halved.changedFees,
    });
    expect(enMessage).toBe(
      [
        "Hello, I am looking at your loan offer of ₹50,000. Could you please change these charges?",
        "Processing fee: from ₹5,000 to ₹2,500",
        "Platform fee: from ₹999 to ₹0",
        `With this, the true APR goes from ${formatPercent(halved.originalApr)} to ${formatPercent(halved.newApr)}. Please confirm the final charges in writing. Thank you.`,
      ].join("\n"),
    );
    expect(enMessage).not.toContain("RupeeLeaf");
    expect(enMessage).not.toContain("9876543210");
    expect(enMessage).not.toContain("officer@example.test");
    expect(enMessage).not.toContain("[PHONE]");

    const waUrl = buildWhatsAppUrl(enMessage);
    expect(waUrl.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(waUrl.slice("https://wa.me/?text=".length))).toBe(
      enMessage,
    );

    const hiMessage = buildBargainMessage({
      language: "hi",
      principal: 50000,
      oldApr: halved.originalApr,
      newApr: halved.newApr!,
      changedFees: [
        {
          id: "processing_fee",
          name: hi.bargain.processingFee,
          oldAmount: 5000,
          newAmount: 2500,
        },
      ],
    });
    expect(hiMessage).toContain(
      "नमस्ते, मैं आपका ₹50,000 का लोन ऑफ़र देख रहा/रही हूँ। क्या आप ये शुल्क बदल सकते हैं?",
    );
    expect(hiMessage).toContain("प्रोसेसिंग फ़ीस: ₹5,000 से ₹2,500");
    expect(hiMessage).toContain(
      `इससे असली APR ${formatPercent(halved.originalApr)} से ${formatPercent(halved.newApr)} हो जाता है।`,
    );

    const teMessage = buildBargainMessage({
      language: "te",
      principal: 50000,
      oldApr: halved.originalApr,
      newApr: halved.newApr!,
      changedFees: [
        {
          id: "processing_fee",
          name: te.bargain.processingFee,
          oldAmount: 5000,
          newAmount: 2500,
        },
      ],
    });
    expect(teMessage).toContain(
      "నమస్తే, మీ ₹50,000 లోన్ ఆఫర్ చూస్తున్నాను. దయచేసి ఈ ఛార్జీలు మార్చగలరా?",
    );
    expect(teMessage).toContain("ప్రాసెసింగ్ ఫీజు: ₹5,000 నుండి ₹2,500");
    expect(teMessage).toContain(
      `దీంతో నిజమైన APR ${formatPercent(halved.originalApr)} నుండి ${formatPercent(halved.newApr)} అవుతుంది.`,
    );
  });

  it("hides Bargain mode when there are no upfront fees or key numbers are missing", () => {
    expect(canShowBargainMode(audit(SAMPLE_TERMS.red_flag))).toBe(true);
    expect(canShowBargainMode(audit(SAMPLE_TERMS.fair))).toBe(true);

    // No upfront fees
    const noFeesAudit = audit({
      ...SAMPLE_TERMS.fair,
      processing_fee: 0,
      insurance_charges: 0,
      other_upfront_charges: [],
    });
    expect(canShowBargainMode(noFeesAudit)).toBe(false);

    // Missing principal
    const noPrincipalAudit = audit({
      ...SAMPLE_TERMS.red_flag,
      principal: null,
    });
    expect(canShowBargainMode(noPrincipalAudit)).toBe(false);

    // Missing tenure
    const noTenureAudit = audit({
      ...SAMPLE_TERMS.red_flag,
      tenure_months: null,
    });
    expect(canShowBargainMode(noTenureAudit)).toBe(false);

    // Missing EMI and rate (so EMI & true APR cannot be computed)
    const noEmiAudit = audit({
      ...SAMPLE_TERMS.red_flag,
      emi: null,
      interest_rate_percent: null,
    });
    expect(canShowBargainMode(noEmiAudit)).toBe(false);
  });

  it("renders accessible, CSP-safe BargainCard markup wired between results grid and ExplanationCard", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/BargainCard.tsx"),
      "utf-8",
    );
    expect(source).toContain('role="switch"');
    expect(source).toContain("aria-valuetext");
    expect(source).toContain('aria-live="polite"');
    expect(source).toContain('rel="noopener noreferrer"');
    expect(source).toContain("prefers-reduced-motion: reduce");
    expect(source).toContain('preserveAspectRatio="none"');
    expect(source).toContain("text-4xl");
    expect(source).toContain("lg:text-7xl");
    expect(source).not.toContain("max-h-[34vh]");
    expect(source).toContain("#0E0E0F");
    expect(source).toContain("#D9BF8C");
    expect(source).not.toMatch(/\bstyle=\{\{/);

    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/App.tsx"),
      "utf-8",
    );
    const findingsIdx = appSource.indexOf("<FindingsList");
    const bargainIdx = appSource.indexOf("<BargainCard");
    const explainIdx = appSource.indexOf("<ExplanationCard");
    expect(findingsIdx).toBeGreaterThan(-1);
    expect(bargainIdx).toBeGreaterThan(findingsIdx);
    expect(explainIdx).toBeGreaterThan(bargainIdx);
    expect(appSource).toContain("canShowBargainMode(auditResult) ? handleTryBargain : undefined");
  });
});

describe("Premium visual layer", () => {
  it("renders ScanOverlay as aria-hidden and pointer-events-none when active and omits it when idle", () => {
    const activeLoop = renderToStaticMarkup(
      createElement(ScanOverlay, { active: true, mode: "loop" }),
    );
    expect(activeLoop).toContain('data-scan-overlay="true"');
    expect(activeLoop).toContain('data-scan-mode="loop"');
    expect(activeLoop).toContain('aria-hidden="true"');
    expect(activeLoop).toContain("pointer-events-none");
    expect(activeLoop).not.toContain("style=");

    const activeOnce = renderToStaticMarkup(
      createElement(ScanOverlay, { active: true, mode: "once" }),
    );
    expect(activeOnce).toContain('data-scan-mode="once"');
    expect(activeOnce).toContain('aria-hidden="true"');
    expect(activeOnce).not.toContain("style=");

    expect(renderToStaticMarkup(createElement(ScanOverlay, { active: false }))).toBe("");
  });

  it("shows the scan overlay in AuditInputCard only while auditing and in ExplanationCard only while loading", () => {
    const baseInputProps = {
      language: "en" as const,
      text: "Sample loan offer",
      onTextChange: () => {},
      selectedSample: null,
      onSelectSample: () => {},
      samples: null,
      preparedImage: null,
      onImagePrepared: () => {},
      onSubmit: () => {},
      error: null,
      onRetry: () => {},
      isCollapsed: false,
      onCheckAnother: () => {},
    };

    const idleInputHtml = renderToStaticMarkup(
      createElement(AuditInputCard, { ...baseInputProps, isAuditing: false }),
    );
    expect(idleInputHtml).not.toContain('data-scan-overlay="true"');
    expect(idleInputHtml).not.toContain("style=");

    const auditingInputHtml = renderToStaticMarkup(
      createElement(AuditInputCard, { ...baseInputProps, isAuditing: true }),
    );
    expect(auditingInputHtml).toContain('data-scan-overlay="true"');
    expect(auditingInputHtml).toContain('aria-hidden="true"');
    expect(auditingInputHtml).not.toContain("style=");

    const idleExplainHtml = renderToStaticMarkup(
      createElement(ExplanationCard, {
        language: "en",
        explanation: null,
        explanationLanguage: null,
        isLoading: false,
        error: null,
        onExplain: () => {},
      }),
    );
    expect(idleExplainHtml).not.toContain('data-scan-overlay="true"');

    const loadingExplainHtml = renderToStaticMarkup(
      createElement(ExplanationCard, {
        language: "en",
        explanation: null,
        explanationLanguage: null,
        isLoading: true,
        error: null,
        onExplain: () => {},
      }),
    );
    expect(loadingExplainHtml).toContain('data-scan-overlay="true"');
    expect(loadingExplainHtml).toContain('aria-hidden="true"');
    expect(loadingExplainHtml).not.toContain("style=");
  });

  it("keeps glass fallbacks, reduced-motion rules, fine icon outlines, and sticky BargainCard ancestors intact", () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), "src/index.css"),
      "utf-8",
    );
    expect(css).toContain("stroke-width: 1.5");
    expect(css).toContain("backdrop-filter: blur(14px)");
    expect(css).toContain("backdrop-filter: blur(16px)");
    expect(css).toContain("prefers-reduced-transparency: reduce");
    expect(css).toContain("@media (hover: hover)");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("scan-beam-loop");
    expect(css).toContain("scan-beam-once");
    expect(css).toContain("hairline-divider-diamond");

    const bargainSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/BargainCard.tsx"),
      "utf-8",
    );
    const bargainSectionTag = bargainSource.match(/<section[\s\S]*?>/)?.[0] ?? "";
    expect(bargainSectionTag).not.toContain("overflow-hidden");
  });
});

describe("client bug fixes", () => {
  it("1) matches built-in sample text after trimming and CRLF normalisation, keeping user text", () => {
    const sampleTexts = Object.values(SAMPLES);
    const crlfSample = `  \r\n${SAMPLES.red_flag.replace(/\n/g, "\r\n")}\r\n  `;

    expect(isMatchingSampleText(SAMPLES.fair, sampleTexts)).toBe(true);
    expect(isMatchingSampleText(crlfSample, sampleTexts)).toBe(true);
    expect(isMatchingSampleText("   \n  ", sampleTexts)).toBe(false);
    expect(
      isMatchingSampleText("My own loan offer: Rs 25,000 for 12 months", sampleTexts),
    ).toBe(false);
    expect(
      isMatchingSampleText(`${SAMPLES.fair}\nExtra note typed by user`, sampleTexts),
    ).toBe(false);
  });

  it("4) removes both turns and restores draft on Stop before text, ignores draft restore on clear/reset, and checks active controller", () => {
    const baseHistory = [
      { id: 1, role: "user" as const, text: "Earlier question" },
      { id: 2, role: "assistant" as const, text: "Earlier answer" },
      { id: 3, role: "user" as const, text: "Pending question" },
      { id: 4, role: "assistant" as const, text: "" },
    ];

    const stoppedEmpty = resolveCoachAbort({
      history: baseHistory,
      userTurnId: 3,
      assistantTurnId: 4,
      receivedAnyDelta: false,
      reason: "stop",
      submittedText: "Pending question",
    });
    expect(stoppedEmpty.history).toEqual(baseHistory.slice(0, 2));
    expect(stoppedEmpty.restoreDraft).toBe("Pending question");

    const partialHistory = [
      ...baseHistory.slice(0, 3),
      { id: 4, role: "assistant" as const, text: "Partial reply" },
    ];
    const stoppedPartial = resolveCoachAbort({
      history: partialHistory,
      userTurnId: 3,
      assistantTurnId: 4,
      receivedAnyDelta: true,
      reason: "stop",
      submittedText: "Pending question",
    });
    expect(stoppedPartial.history[3]?.stopped).toBe(true);
    expect(stoppedPartial.history[2]?.text).toBe("Pending question");
    expect(stoppedPartial.restoreDraft).toBeNull();

    for (const reason of ["clear", "reset", "unmount"] as const) {
      const outcome = resolveCoachAbort({
        history: baseHistory,
        userTurnId: 3,
        assistantTurnId: 4,
        receivedAnyDelta: false,
        reason,
        submittedText: "Pending question",
      });
      expect(outcome.restoreDraft).toBeNull();
    }

    const oldCtrl = new AbortController();
    const newCtrl = new AbortController();
    expect(isActiveCoachRequest(newCtrl, oldCtrl)).toBe(false);
    expect(isActiveCoachRequest(null, oldCtrl)).toBe(false);
    expect(isActiveCoachRequest(newCtrl, newCtrl)).toBe(true);
  });

  it("5) replaces the failed user and assistant turns on Try again instead of duplicating the question", () => {
    const history = [
      { id: 1, role: "user" as const, text: "First question" },
      { id: 2, role: "assistant" as const, text: "First answer" },
      { id: 3, role: "user" as const, text: "Retried question" },
      { id: 4, role: "assistant" as const, text: "Cut off partial reply" },
    ];

    const retried = prepareCoachTurnsForSend({
      history,
      failedPair: { userTurnId: 3, assistantTurnId: 4 },
      replaceFailed: true,
      userTurnId: 5,
      assistantTurnId: 6,
      trimmedText: "Retried question",
    });
    expect(retried.priorTurns).toEqual(history.slice(0, 2));
    expect(retried.nextHistory).toEqual([
      { id: 1, role: "user", text: "First question" },
      { id: 2, role: "assistant", text: "First answer" },
      { id: 5, role: "user", text: "Retried question" },
      { id: 6, role: "assistant", text: "" },
    ]);

    const normalSend = prepareCoachTurnsForSend({
      history,
      failedPair: { userTurnId: 3, assistantTurnId: 4 },
      replaceFailed: false,
      userTurnId: 5,
      assistantTurnId: 6,
      trimmedText: "New follow-up",
    });
    expect(normalSend.priorTurns).toHaveLength(4);
    expect(normalSend.nextHistory).toHaveLength(6);
  });

  it("6) snaps stepped fee slider values back to the original amount when value + step exceeds it", () => {
    expect(snapFeeSliderValue(990, 999, 10)).toBe(999);
    expect(snapFeeSliderValue(980, 999, 10)).toBe(980);
    expect(snapFeeSliderValue(0, 999, 10)).toBe(0);
    expect(snapFeeSliderValue(999, 999, 10)).toBe(999);
    expect(snapFeeSliderValue(4950, 5000, 50)).toBe(4950);
    expect(snapFeeSliderValue(5000, 5000, 50)).toBe(5000);
    expect(snapFeeSliderValue(Number.NaN, 999, 10)).toBe(999);

    const bargainSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/BargainCard.tsx"),
      "utf-8",
    );
    expect(bargainSource).toContain("snapFeeSliderValue(");
  });

  it("8) stores burned covers on PreparedImage, keeps them across remounts, and rolls back with alert on burn failure", () => {
    const cleanBlob = new Blob(["clean"], { type: "image/jpeg" });
    const burnedBlob1 = new Blob(["burned-1"], { type: "image/jpeg" });
    const burnedBlob2 = new Blob(["burned-1-and-2"], { type: "image/jpeg" });
    const cover1 = { x: 0.1, y: 0.1, width: 0.2, height: 0.1 };
    const cover2 = { x: 0.4, y: 0.5, width: 0.3, height: 0.12 };

    const initial: PreparedImage = {
      blob: cleanBlob,
      cleanBlob,
      previewUrl: "blob:test-preview",
      originalName: "offer.jpg",
      width: 1000,
      height: 800,
      sizeBytes: cleanBlob.size,
      coverCount: 0,
      covers: [],
    };

    const afterFirst = applyBurnedCovers(initial, burnedBlob1, [cover1]);
    expect(initial.covers).toEqual([]);
    expect(afterFirst.covers).toEqual([cover1]);
    expect(afterFirst.coverCount).toBe(1);
    expect(afterFirst.blob).toBe(burnedBlob1);
    expect(afterFirst.sizeBytes).toBe(burnedBlob1.size);

    // Failure while adding cover2 rolls back to cover1 and surfaces imageReadError
    const failedOutcome = resolveCoverBurnOutcome({
      succeeded: false,
      attemptedCovers: [cover1, cover2],
      lastBurnedCovers: afterFirst.covers,
    });
    expect(failedOutcome.showError).toBe(true);
    expect(failedOutcome.covers).toEqual([cover1]);

    // Succeeding after retry keeps both cover1 and cover2
    const succeededOutcome = resolveCoverBurnOutcome({
      succeeded: true,
      attemptedCovers: [cover1, cover2],
      lastBurnedCovers: afterFirst.covers,
    });
    expect(succeededOutcome.showError).toBe(false);
    expect(succeededOutcome.covers).toEqual([cover1, cover2]);

    const afterSecond = applyBurnedCovers(
      afterFirst,
      burnedBlob2,
      succeededOutcome.covers,
    );
    expect(afterSecond.covers).toEqual([cover1, cover2]);
    expect(afterSecond.coverCount).toBe(2);

    // Remounted PhotoCoverCanvas restores cover count badge from image.covers
    const remountedHtml = renderToStaticMarkup(
      createElement(PhotoCoverCanvas, {
        language: "en",
        image: afterSecond,
        disabled: false,
        onImageUpdated: () => {},
        onBurningChange: () => {},
      }),
    );
    expect(remountedHtml).toContain("2 areas covered");
  });
});
