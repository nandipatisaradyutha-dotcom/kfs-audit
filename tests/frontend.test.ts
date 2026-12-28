import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "../src/i18n/en.json";
import hi from "../src/i18n/hi.json";
import te from "../src/i18n/te.json";
import {
  buildCoachRequestMessages,
  formatDocumentKind,
  formatFindingMessage,
  formatInr,
  formatPercent,
  mapApiErrorCode,
} from "../src/lib/format.ts";
import {
  computeResizedDimensions,
  moveCoverRect,
  normalizeCoverRect,
  resizeCoverRect,
} from "../src/lib/imagePrep.ts";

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

  it("drops empty assistant messages and truncates coach messages to 2000 characters", () => {
    const longText = "a".repeat(2500);
    const result = buildCoachRequestMessages(
      [
        { role: "user", text: "First question" },
        { role: "assistant", text: "" },
        { role: "assistant", text: "   \n  " },
        { role: "assistant", text: longText },
      ],
      "b".repeat(2100),
    );

    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({ role: "user", text: "First question" });
    expect(result[1].role).toBe("assistant");
    expect(result[1].text).toHaveLength(2000);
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
