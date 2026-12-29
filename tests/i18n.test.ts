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

  it("contains exact requested Loan Lens strings in en, hi, and te", () => {
    expect(en.lens.checkMyLoan).toBe("Check my loan");
    expect(hi.lens.checkMyLoan).toBe("मेरा लोन जाँचें");
    expect(te.lens.checkMyLoan).toBe("నా లోన్ తనిఖీ చేయండి");

    expect(en.lens.seeOfferAudited).toBe("See this offer audited");
    expect(hi.lens.seeOfferAudited).toBe("इस ऑफ़र की जाँच देखें");
    expect(te.lens.seeOfferAudited).toBe("ఈ ఆఫర్ తనిఖీ చూడండి");

    expect(en.lens.offerRate).toBe("Only 2% a month");
    expect(hi.lens.offerRate).toBe("सिर्फ़ 2% महीना");
    expect(te.lens.offerRate).toBe("నెలకు కేవలం 2%");

    expect(en.lens.offerEmi).toBe("{emi} a month for {months} months");
    expect(hi.lens.offerEmi).toBe("{months} महीने, हर महीने {emi}");
    expect(te.lens.offerEmi).toBe("{months} నెలలు, నెలకు {emi}");

    expect(en.lens.truthLabel).toBe("What you really get");
    expect(hi.lens.truthLabel).toBe("असल में मिलेंगे");
    expect(te.lens.truthLabel).toBe("నిజంగా వచ్చేది");

    expect(en.lens.truthApr).toBe("{apr} true APR");
    expect(hi.lens.truthApr).toBe("{apr} असली APR");
    expect(te.lens.truthApr).toBe("{apr} నిజమైన APR");

    expect(en.lens.truthFees).toBe("{fees} taken in fees");
    expect(hi.lens.truthFees).toBe("{fees} फ़ीस में कटे");
    expect(te.lens.truthFees).toBe("{fees} ఫీజులుగా పోయింది");

    expect(en.lens.fictionalSample).toBe("Fictional sample");
    expect(hi.lens.fictionalSample).toBe("काल्पनिक नमूना");
    expect(te.lens.fictionalSample).toBe("కల్పిత నమూనా");

    expect(en.lens.moveLens).toBe("Move the lens");
    expect(hi.lens.moveLens).toBe("लेंस घुमाएँ");
    expect(te.lens.moveLens).toBe("లెన్స్ కదపండి");

    expect(en.lens.hint).toBe("Drag the lens or use the slider.");
    expect(hi.lens.hint).toBe("लेंस को खींचें या स्लाइडर का इस्तेमाल करें।");
    expect(te.lens.hint).toBe("లెన్స్‌ను లాగండి లేదా స్లైడర్ వాడండి.");

    expect(en.coach.stillWorking).toBe("Still working on it");
    expect(hi.coach.stillWorking).toBe("अभी जवाब बन रहा है");
    expect(te.coach.stillWorking).toBe("ఇంకా సిద్ధం చేస్తున్నాం");

    expect(en.coach.savedNote).toBe("Saved Gemini 4 answer to this question");
    expect(hi.coach.savedNote).toBe("इस सवाल का सहेजा गया Gemini 4 जवाब");
    expect(te.coach.savedNote).toBe("ఈ ప్రశ్నకు సేవ్ చేసిన Gemini 4 సమాధానం");
  });

  it("contains exact requested Bargain mode strings in en, hi, and te", () => {
    expect(en.bargain.heading).toBe("Bargain mode");
    expect(hi.bargain.heading).toBe("मोलभाव करके देखें");
    expect(te.bargain.heading).toBe("బేరమాడి చూడండి");

    expect(en.bargain.waive).toBe("Waive");
    expect(hi.bargain.waive).toBe("माफ़");
    expect(te.bargain.waive).toBe("మాఫీ");

    expect(en.bargain.waiveAll).toBe("Waive all fees");
    expect(hi.bargain.waiveAll).toBe("सारी फ़ीस माफ़");
    expect(te.bargain.waiveAll).toBe("అన్ని ఫీజులు మాఫీ");

    expect(en.bargain.reset).toBe("Reset");
    expect(hi.bargain.reset).toBe("पहले जैसा");
    expect(te.bargain.reset).toBe("మొదటిలా");

    expect(en.bargain.newTrueApr).toBe("New true APR");
    expect(hi.bargain.newTrueApr).toBe("नया असली APR");
    expect(te.bargain.newTrueApr).toBe("కొత్త నిజమైన APR");

    expect(en.bargain.allWaivedNote).toBe(
      "Even with no fees, this loan costs {apr} a year.",
    );
    expect(hi.bargain.allWaivedNote).toBe(
      "बिना किसी फ़ीस के भी यह लोन साल का {apr} पड़ता है।",
    );
    expect(te.bargain.allWaivedNote).toBe(
      "ఏ ఫీజు లేకపోయినా ఈ లోన్ ఏడాదికి {apr} పడుతుంది.",
    );

    expect(en.bargain.messageHint).toBe("Lower a fee to write your message.");
    expect(hi.bargain.messageHint).toBe("संदेश बनाने के लिए कोई फ़ीस घटाएँ।");
    expect(te.bargain.messageHint).toBe("సందేశం కోసం ఒక ఫీజు తగ్గించండి.");

    expect(en.bargain.note).toBe(
      "This is your own what-if. The lender decides whether to change a fee.",
    );
    expect(hi.bargain.note).toBe(
      "यह सिर्फ़ आपका अंदाज़ा है। फ़ीस बदलना लेंडर पर है।",
    );
    expect(te.bargain.note).toBe(
      "ఇది మీ అంచనా మాత్రమే. ఫీజు మార్చడం లెండర్ నిర్ణయం.",
    );

    expect(en.bargain.tryBargain).toBe("Try to bargain");
    expect(hi.bargain.tryBargain).toBe("मोलभाव करके देखें");
    expect(te.bargain.tryBargain).toBe("బేరమాడి చూడండి");
  });
});
