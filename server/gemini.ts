/**
 * Server-side Gemini 4 wrapper for extraction, explanation, and streaming coach.
 *
 * Uses ai.models.generateContent and ai.models.generateContentStream with
 * responseMimeType "application/json" and responseSchema for structured output.
 * Every call is bounded by a 45s AbortController timeout with no automatic retries.
 * Never logs the API key, document text, or chat text.
 */

import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Schema,
} from "@google/genai";
import { FIXED_GEMINI_MODEL } from "./config.ts";
import { buildCoachPrompt, buildExplainPrompt, EXTRACT } from "./prompts.ts";
import { normalizeLoanTerms } from "./sanitize.ts";
import {
  LOAN_TERMS_FIELD_DESCRIPTIONS,
  type AuditResult,
  type ChatMessage,
  type Explanation,
  type Language,
  type LoanTerms,
} from "./schemas.ts";

export type GeminiErrorCode =
  | "ai_unavailable"
  | "ai_rate_limited"
  | "ai_timeout"
  | "ai_busy";

export const AI_TIMEOUT_MESSAGE =
  "Gemini is taking too long. Please try again in a minute.";

export const AI_RATE_LIMITED_MESSAGE =
  "The free daily Gemini limit may have been reached. Please try again later. The built-in samples still work.";

export const AI_BUSY_MESSAGE =
  "The AI service is busy right now. Please try again in a minute.";

export const AI_UNAVAILABLE_MESSAGE =
  "The AI service didn't answer. Please try again.";

export class GeminiError extends Error {
  public readonly code: GeminiErrorCode;
  public readonly status: number;
  public readonly detail: string;

  constructor(code: GeminiErrorCode, detail: string, status: number) {
    super(detail);
    this.name = "GeminiError";
    this.code = code;
    this.status = status;
    this.detail = detail;
  }
}

export interface ExtractInput {
  text?: string;
  imageBytes?: Buffer;
  mimeType?: string;
}

export interface GeminiCallOptions {
  signal?: AbortSignal;
}

export interface GeminiService {
  extract(input: ExtractInput, options?: GeminiCallOptions): Promise<LoanTerms>;
  explain(
    auditResult: AuditResult,
    language: Language,
    options?: GeminiCallOptions,
  ): Promise<Explanation>;
  coach(
    messages: ChatMessage[],
    auditResult: AuditResult | null,
    mode: "ask" | "roleplay",
    language: Language,
    options?: GeminiCallOptions,
  ): AsyncIterable<string>;
}

export interface GeminiClientLike {
  models: {
    generateContent(params: Record<string, unknown>): Promise<{ text?: string }>;
    generateContentStream(
      params: Record<string, unknown>,
    ): Promise<AsyncIterable<{ text?: string }>>;
  };
}

export const LOAN_TERMS_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    document_kind: {
      type: Type.STRING,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.document_kind,
    },
    lender_name: {
      type: Type.STRING,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.lender_name,
    },
    loan_type: {
      type: Type.STRING,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.loan_type,
    },
    principal: {
      type: Type.NUMBER,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.principal,
    },
    interest_rate_percent: {
      type: Type.NUMBER,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.interest_rate_percent,
    },
    rate_is_monthly_on_document: {
      type: Type.BOOLEAN,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.rate_is_monthly_on_document,
    },
    rate_type: {
      type: Type.STRING,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.rate_type,
    },
    tenure_months: {
      type: Type.INTEGER,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.tenure_months,
    },
    emi: {
      type: Type.NUMBER,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.emi,
    },
    processing_fee: {
      type: Type.NUMBER,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.processing_fee,
    },
    insurance_charges: {
      type: Type.NUMBER,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.insurance_charges,
    },
    other_upfront_charges: {
      type: Type.ARRAY,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.other_upfront_charges,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING, description: "Charge name as written" },
          amount: { type: Type.NUMBER, description: "Charge amount in rupees" },
        },
        required: ["name", "amount"],
      },
    },
    penal_charges: {
      type: Type.STRING,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.penal_charges,
    },
    foreclosure_charges: {
      type: Type.STRING,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.foreclosure_charges,
    },
    apr_stated_percent: {
      type: Type.NUMBER,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.apr_stated_percent,
    },
    cooling_off_days: {
      type: Type.INTEGER,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.cooling_off_days,
    },
    grievance_contact: {
      type: Type.STRING,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.grievance_contact,
    },
    is_digital_loan: {
      type: Type.BOOLEAN,
      nullable: true,
      description: LOAN_TERMS_FIELD_DESCRIPTIONS.is_digital_loan,
    },
  },
  required: ["other_upfront_charges"],
};

export const EXPLANATION_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description:
        "What the loan really costs in two or three plain sentences, using true APR and total cost.",
    },
    looks_fair: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Things that look normal or clearly disclosed.",
    },
    worth_checking: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Things to ask about, based on the findings.",
    },
    questions_for_lender: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Exactly three polite questions the borrower can ask.",
    },
  },
  required: [
    "summary",
    "looks_fair",
    "worth_checking",
    "questions_for_lender",
  ],
};

function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { status?: unknown; code?: unknown; message?: unknown };
  if (record.status === 429 || record.code === 429) return true;
  if (typeof record.message === "string") {
    return /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(record.message);
  }
  return false;
}

function isServiceBusyError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { status?: unknown; code?: unknown; message?: unknown };
  if (record.status === 503 || record.code === 503) return true;
  if (typeof record.message === "string") {
    return /\b503\b|UNAVAILABLE|high demand/i.test(record.message);
  }
  return false;
}

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "TimeoutError" || name === "AbortError";
}

function toGeminiError(err: unknown, timedOut: boolean): GeminiError {
  if (err instanceof GeminiError) return err;
  if (timedOut || isAbortOrTimeoutError(err)) {
    return new GeminiError("ai_timeout", AI_TIMEOUT_MESSAGE, 504);
  }
  if (isRateLimitError(err)) {
    return new GeminiError(
      "ai_rate_limited",
      AI_RATE_LIMITED_MESSAGE,
      429,
    );
  }
  if (isServiceBusyError(err)) {
    return new GeminiError("ai_busy", AI_BUSY_MESSAGE, 503);
  }
  return new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
}

function parseJsonObject(rawText: string | undefined): Record<string, unknown> {
  if (!rawText || typeof rawText !== "string") {
    throw new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
  }
  try {
    const parsed: unknown = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected JSON object");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
  }
}

function normalizeExplanation(raw: Record<string, unknown>): Explanation {
  const toStringArray = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
      : [];

  if (typeof raw.summary !== "string") {
    throw new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
  }

  return {
    summary: raw.summary,
    looks_fair: toStringArray(raw.looks_fair),
    worth_checking: toStringArray(raw.worth_checking),
    questions_for_lender: toStringArray(raw.questions_for_lender),
  };
}

interface AbortScope {
  signal: AbortSignal;
  timedOut: () => boolean;
  callerAborted: () => boolean;
  raceWithAbort: <T>(promise: Promise<T>) => Promise<T>;
  cleanup: () => void;
}

function createAbortScope(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): AbortScope {
  const controller = new AbortController();
  let didTimeout = false;
  let didCallerAbort = false;

  const onExternalAbort = () => {
    didCallerAbort = true;
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      didCallerAbort = true;
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    didTimeout = true;
    const timeoutErr = new DOMException(
      "Gemini request timed out",
      "TimeoutError",
    );
    controller.abort(timeoutErr);
  }, timeoutMs);

  const raceWithAbort = <T>(promise: Promise<T>): Promise<T> => {
    if (controller.signal.aborted) {
      return Promise.reject(
        controller.signal.reason ??
          new DOMException("Aborted", didTimeout ? "TimeoutError" : "AbortError"),
      );
    }

    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        reject(
          controller.signal.reason ??
            new DOMException(
              "Aborted",
              didTimeout ? "TimeoutError" : "AbortError",
            ),
        );
      };

      controller.signal.addEventListener("abort", onAbort, { once: true });
      promise.then(
        (value) => {
          controller.signal.removeEventListener("abort", onAbort);
          resolve(value);
        },
        (error) => {
          controller.signal.removeEventListener("abort", onAbort);
          reject(error);
        },
      );
    });
  };

  const cleanup = () => {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  };

  return {
    signal: controller.signal,
    timedOut: () => didTimeout,
    callerAborted: () => didCallerAbort,
    raceWithAbort,
    cleanup,
  };
}

export function createGeminiService(options: {
  apiKey?: string;
  model?: string;
  timeoutMs?: number;
  client?: GeminiClientLike;
}): GeminiService {
  const model = options.model ?? FIXED_GEMINI_MODEL;
  const timeoutMs = options.timeoutMs ?? 45_000;
  let clientInstance: GeminiClientLike | undefined = options.client;

  function getClient(): GeminiClientLike {
    if (clientInstance) return clientInstance;
    if (!options.apiKey) {
      throw new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
    }
    clientInstance = new GoogleGenAI({
      apiKey: options.apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    }) as unknown as GeminiClientLike;
    return clientInstance;
  }

  async function extract(
    input: ExtractInput,
    callOptions?: GeminiCallOptions,
  ): Promise<LoanTerms> {
    const scope = createAbortScope(timeoutMs, callOptions?.signal);
    try {
      const parts: Array<Record<string, unknown>> = [];
      if (input.imageBytes && input.mimeType) {
        parts.push({
          inlineData: {
            mimeType: input.mimeType,
            data: input.imageBytes.toString("base64"),
          },
        });
      }
      if (input.text && input.text.trim().length > 0) {
        parts.push({ text: input.text });
      }

      const client = getClient();
      const response = await scope.raceWithAbort(
        client.models.generateContent({
          model,
          contents: [{ role: "user", parts }],
          config: {
            systemInstruction: EXTRACT,
            responseMimeType: "application/json",
            responseSchema: LOAN_TERMS_RESPONSE_SCHEMA,
            temperature: 0.1,
            // Lowest supported thinking level for gemini-4-hydrogen (MINIMAL returns HTTP 400)
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.LOW,
            },
            abortSignal: scope.signal,
          },
        }),
      );

      const parsed = parseJsonObject(response.text);
      return normalizeLoanTerms(parsed);
    } catch (err) {
      if (scope.callerAborted() && !scope.timedOut()) {
        throw new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
      }
      throw toGeminiError(err, scope.timedOut());
    } finally {
      scope.cleanup();
    }
  }

  async function explain(
    auditResult: AuditResult,
    language: Language,
    callOptions?: GeminiCallOptions,
  ): Promise<Explanation> {
    const scope = createAbortScope(timeoutMs, callOptions?.signal);
    try {
      const client = getClient();
      const response = await scope.raceWithAbort(
        client.models.generateContent({
          model,
          contents: JSON.stringify(auditResult),
          config: {
            systemInstruction: buildExplainPrompt(language),
            responseMimeType: "application/json",
            responseSchema: EXPLANATION_RESPONSE_SCHEMA,
            temperature: 0.2,
            // Lowest supported thinking level for gemini-4-hydrogen (MINIMAL returns HTTP 400)
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.LOW,
            },
            abortSignal: scope.signal,
          },
        }),
      );

      const parsed = parseJsonObject(response.text);
      return normalizeExplanation(parsed);
    } catch (err) {
      if (scope.callerAborted() && !scope.timedOut()) {
        throw new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
      }
      throw toGeminiError(err, scope.timedOut());
    } finally {
      scope.cleanup();
    }
  }

  async function* coach(
    messages: ChatMessage[],
    auditResult: AuditResult | null,
    mode: "ask" | "roleplay",
    language: Language,
    callOptions?: GeminiCallOptions,
  ): AsyncIterable<string> {
    const scope = createAbortScope(timeoutMs, callOptions?.signal);
    try {
      const client = getClient();
      const contents = messages.map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.text }],
      }));

      const stream = await scope.raceWithAbort(
        client.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction: buildCoachPrompt(mode, language, auditResult),
            // Lowest supported thinking level for gemini-4-hydrogen (MINIMAL returns HTTP 400)
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.LOW,
            },
            abortSignal: scope.signal,
          },
        }),
      );

      const iterator = stream[Symbol.asyncIterator]();
      let hasNonEmptyText = false;
      while (true) {
        const next = await scope.raceWithAbort(iterator.next());
        if (next.done) break;
        const delta = next.value?.text;
        if (typeof delta === "string" && delta.length > 0) {
          if (delta.trim().length > 0) {
            hasNonEmptyText = true;
          }
          yield delta;
        }
      }

      if (!hasNonEmptyText && !(scope.callerAborted() && !scope.timedOut())) {
        throw new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
      }
    } catch (err) {
      if (scope.callerAborted() && !scope.timedOut()) {
        return;
      }
      throw toGeminiError(err, scope.timedOut());
    } finally {
      scope.cleanup();
    }
  }

  return { extract, explain, coach };
}
