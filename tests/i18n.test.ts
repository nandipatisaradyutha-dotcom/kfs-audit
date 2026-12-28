import { describe, expect, it } from "vitest";
import en from "../src/i18n/en.json";
import hi from "../src/i18n/hi.json";
import te from "../src/i18n/te.json";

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

function flattenKeys(
  obj: Record<string, unknown>,
  prefix = "",
): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [childKey, childVal] of flattenKeys(
        value as Record<string, unknown>,
        path,
      )) {
        out.set(childKey, childVal);
      }
    } else {
      out.set(path, String(value));
    }
  }
  return out;
}

function extractPlaceholders(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

describe("i18n dictionaries (en / hi / te)", () => {
  const enMap = flattenKeys(en);
  const hiMap = flattenKeys(hi);
  const teMap = flattenKeys(te);

  it("has identical key sets across en.json, hi.json, and te.json", () => {
    const enKeys = [...enMap.keys()].sort();
    const hiKeys = [...hiMap.keys()].sort();
    const teKeys = [...teMap.keys()].sort();

    expect(hiKeys).toEqual(enKeys);
    expect(teKeys).toEqual(enKeys);
  });

  it("preserves identical {placeholders} across all three languages", () => {
    for (const [key, enText] of enMap.entries()) {
      const expected = extractPlaceholders(enText);
      expect(
        extractPlaceholders(hiMap.get(key) ?? ""),
        `Hindi placeholders mismatch for ${key}`,
      ).toEqual(expected);
      expect(
        extractPlaceholders(teMap.get(key) ?? ""),
        `Telugu placeholders mismatch for ${key}`,
      ).toEqual(expected);
    }
  });

  it("covers every finding code message and explanation in all three languages", () => {
    for (const [lang, dict] of [
      ["en", en],
      ["hi", hi],
      ["te", te],
    ] as const) {
      const messages = dict.findings.messages as Record<string, string>;
      const explanations = dict.findings.explanations as Record<string, string>;
      for (const code of ALL_FINDING_CODES) {
        expect(messages[code], `${lang} missing message for ${code}`).toBeTruthy();
        expect(
          explanations[code],
          `${lang} missing explanation for ${code}`,
        ).toBeTruthy();
      }
    }
  });

  it("uses the review sheet's improved wordings in Hindi and Telugu", () => {
    expect(hi.findings.fields.grievance_contact).toBe("शिकायत के लिए संपर्क");
    expect(hi.explain.loading).toBe("आसान भाषा में लिख रहे हैं…");

    expect(te.tagline).toBe("సంతకం చేసే ముందు లోన్ నిజమైన ఖర్చు తెలుసుకోండి.");
    expect(te.verdict.FAIR).toBe("బాగానే ఉంది");
    expect(te.numbers.trueApr).toBe("నిజమైన APR (మా లెక్క)");
    expect(te.numbers.effectiveRate).toBe("చక్రవడ్డీతో కలిపి వార్షిక రేటు");
    expect(te.findings.fields.grievance_contact).toBe(
      "ఫిర్యాదు కోసం సంప్రదించే వివరాలు",
    );
    expect(te.findings.messages.APR_UNDERSTATED).toContain("నిజమైన APR");

    expect(hi.coach.heading).toBe("लोन कोच");
    expect(hi.coach.tabAsk).toBe("सवाल पूछें");
    expect(hi.coach.tabRoleplay).toBe("ऋणदाता के साथ अभ्यास");
    expect(hi.coach.tipLabel).toBe("कोच की सलाह:");

    expect(te.coach.heading).toBe("లోన్ కోచ్");
    expect(te.coach.tabAsk).toBe("ప్రశ్నలు అడగండి");
    expect(te.coach.tabRoleplay).toBe("రుణదాతతో సాధన");
    expect(te.coach.tipLabel).toBe("కోచ్ సలహా:");

    expect(hi.input.coverHint).toBe(
      "भेजने से पहले फ़ोटो में ID, खाता या फ़ोन नंबर पर उँगली फेरकर उसे ढक दें।",
    );
    expect(hi.input.coverClear).toBe("ढके हिस्से फिर दिखाएँ");
    expect(te.input.coverHint).toBe(
      "పంపే ముందు ఫోటోలోని ID, ఖాతా లేదా ఫోన్ నంబర్ మీద వేలితో గీసి దాన్ని దాచండి.",
    );
    expect(te.input.coverClear).toBe("దాచిన భాగాలను మళ్ళీ చూపించండి");

    expect(en.errors.aiTimeout).toBe(
      "Gemini is taking too long. Please try again in a minute.",
    );
    expect(en.coach.errorTimeout).toBe(
      "Gemini is taking too long. Please try again in a minute.",
    );
    expect(en.errors.aiRateLimit.toLowerCase()).toContain("daily");
    expect(en.errors.aiTimeout.toLowerCase()).not.toContain("limit");
  });

  it("provides 4 starter questions for general Ask, audited Ask, and roleplay in all languages", () => {
    for (const [lang, dict] of [
      ["en", en],
      ["hi", hi],
      ["te", te],
    ] as const) {
      expect(
        Object.keys(dict.coach.startersGeneral),
        `${lang} startersGeneral`,
      ).toHaveLength(4);
      expect(
        Object.keys(dict.coach.startersAudited),
        `${lang} startersAudited`,
      ).toHaveLength(4);
      expect(
        Object.keys(dict.coach.startersRoleplay),
        `${lang} startersRoleplay`,
      ).toHaveLength(4);
    }
  });
});
