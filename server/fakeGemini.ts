/**
 * Offline fake Gemini service used when FAKE_GEMINI=1.
 */

import type {
  ExtractInput,
  GeminiCallOptions,
  GeminiService,
} from "./gemini.ts";
import { SAMPLE_TERMS } from "./samples.ts";
import {
  Verdict,
  type AuditResult,
  type ChatMessage,
  type Explanation,
  type Language,
  type LoanTerms,
} from "./schemas.ts";

const TIP_PREFIX: Record<Language, string> = {
  en: "Coach tip:",
  hi: "कोच की सलाह:",
  te: "కోచ్ సలహా:",
};

function pickSampleTerms(text: string | undefined): LoanTerms {
  const lower = (text ?? "").toLowerCase();
  if (lower.includes("nilgiri")) {
    return structuredClone(SAMPLE_TERMS.fair);
  }
  if (lower.includes("kaveri")) {
    return structuredClone(SAMPLE_TERMS.check);
  }
  return structuredClone(SAMPLE_TERMS.red_flag);
}

function buildFakeExplanation(
  auditResult: AuditResult,
  language: Language,
): Explanation {
  const apr = auditResult.numbers.true_apr_percent ?? 0;
  const totalCost = Math.round(auditResult.numbers.total_cost ?? 0);
  const isFair = auditResult.verdict === Verdict.FAIR;

  if (language === "hi") {
    return {
      summary: `इस लोन की असली वार्षिक लागत (APR) लगभग ${apr.toFixed(2)}% है और कुल अतिरिक्त लागत ₹${totalCost} है।`,
      looks_fair: isFair
        ? ["मुख्य शुल्क और ब्याज दर स्पष्ट रूप से लिखे गए हैं।"]
        : [],
      worth_checking: isFair
        ? []
        : ["सही APR और सभी शुरुआती शुल्कों की लिखित पुष्टि लें।"],
      questions_for_lender: [
        "क्या आप सभी शुल्कों सहित अंतिम APR लिखित में दे सकते हैं?",
        "क्या इस लोन के साथ कोई अनिवार्य बीमा जुड़ा है?",
        "समय से पहले लोन बंद करने पर कितना शुल्क लगेगा?",
      ],
    };
  }

  if (language === "te") {
    return {
      summary: `ఈ లోన్ అసలు వార్షిక ఖర్చు (APR) సుమారు ${apr.toFixed(2)}% మరియు మొత్తం ఖర్చు ₹${totalCost}.`,
      looks_fair: isFair
        ? ["ప్రధాన ఫీజులు మరియు వడ్డీ రేటు స్పష్టంగా చూపబడ్డాయి."]
        : [],
      worth_checking: isFair
        ? []
        : ["ఖచ్చితమైన APR మరియు అన్ని ముందస్తు ఫీజులను లిఖితపూర్వకంగా అడగండి."],
      questions_for_lender: [
        "అన్ని ఫీజులతో కలిపి అసలు APR ను లిఖితపూర్వకంగా ఇవ్వగలరా?",
        "ఈ లోన్ తో ఏదైనా బీమా తప్పనిసరిగా ఉందా?",
        "గడువుకు ముందే లోన్ మూసివేస్తే ఎంత ఛార్జీ ఉంటుంది?",
      ],
    };
  }

  return {
    summary: `This loan has a true APR of about ${apr.toFixed(2)}% and a total cost of Rs ${totalCost}. That includes any upfront fees deducted before you receive the money.`,
    looks_fair: isFair
      ? ["Key terms, fees, and the stated APR are clearly disclosed."]
      : [],
    worth_checking: isFair
      ? []
      : ["Ask the lender to confirm the true APR and every upfront fee in writing."],
    questions_for_lender: [
      "Can you send the full Key Fact Statement showing the true APR in writing?",
      "Are any insurance or platform charges optional?",
      "What exact charges apply if I repay late or close the loan early?",
    ],
  };
}

function buildFakeCoachReply(
  mode: "ask" | "roleplay",
  language: Language,
  hasAudit: boolean,
): string {
  if (mode === "roleplay") {
    if (language === "hi") {
      return `मैं शुल्क और APR का विवरण जांचकर आपको लिखित में भेज दूंगा।\n${TIP_PREFIX.hi} हर शुल्क की राशि और वापसी योग्य होने की बात सीधे पूछें।`;
    }
    if (language === "te") {
      return `ఫీజులు మరియు APR వివరాలను నేను తనిఖీ చేసి మీకు లిఖితపూర్వకంగా పంపుతాను.\n${TIP_PREFIX.te} ప్రతి ఫీజు మొత్తం మరియు అది తప్పనిసరి కాదో స్పష్టంగా అడగండి.`;
    }
    return `I will check the full fee schedule and confirm the exact APR for you in writing.\n${TIP_PREFIX.en} Ask directly which upfront fees are deducted before disbursal.`;
  }

  if (language === "hi") {
    return hasAudit
      ? "इस जाँच के आधार पर, साइन करने से पहले सभी शुरुआती फ़ीस और असली APR की लिखित पुष्टि ज़रूर लें।"
      : "यह सामान्य जानकारी है — सटीक उत्तर आपके अपने लोन दस्तावेज़ पर निर्भर करता है। साइन करने से पहले लिखित KFS मांगें।";
  }
  if (language === "te") {
    return hasAudit
      ? "ఈ తనిఖీ ఆధారంగా, సంతకం చేసే ముందు అన్ని ముందస్తు ఫీజులు మరియు నిజమైన APR ను రాతపూర్వకంగా నిర్ధారించుకోండి."
      : "ఇది సాధారణ సమాచారం — ఖచ్చితమైన జవాబు మీ సొంత లోన్ పత్రంపై ఆధారపడి ఉంటుంది. సంతకం ముందు రాతపూర్వక KFS ను అడగండి.";
  }
  return hasAudit
    ? "Based on this audit, ask for written confirmation of the true APR and all upfront fees before signing."
    : "In general, exact figures depend on your own loan document. Always ask for the written Key Fact Statement before signing.";
}

export function createFakeGeminiService(): GeminiService {
  return {
    async extract(input: ExtractInput): Promise<LoanTerms> {
      return pickSampleTerms(input.text);
    },

    async explain(
      auditResult: AuditResult,
      language: Language,
    ): Promise<Explanation> {
      return buildFakeExplanation(auditResult, language);
    },

    async *coach(
      _messages: ChatMessage[],
      auditResult: AuditResult | null,
      mode: "ask" | "roleplay",
      language: Language,
      options?: GeminiCallOptions,
    ): AsyncIterable<string> {
      const reply = buildFakeCoachReply(mode, language, auditResult !== null);
      const chunks = reply.split(/(?<= )/);
      for (const chunk of chunks) {
        if (options?.signal?.aborted) return;
        yield chunk;
      }
    },
  };
}
