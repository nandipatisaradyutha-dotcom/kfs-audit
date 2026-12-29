/**
 * Server-side Gemini 4 wrapper for extraction, explanation, and streaming coach.
 *
 * Uses ai.models.generateContent and ai.models.generateContentStream with
 * responseMimeType "application/json" and responseSchema for structured output.
 * Tries primary gemini-4-hydrogen first, with at most one backup attempt on
 * gemini-helium for 503/429/5xx, timeout, or empty/unusable output.
 * SDK retries are disabled (retryOptions.attempts = 1).
 * Never logs the API key, document text, or chat text.
 */

import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Schema,
} from "@google/genai";
import {
  ALLOWED_GEMINI_MODELS,
  BACKUP_GEMINI_MODEL,
  FIXED_GEMINI_MODEL,
} from "./config.ts";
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

export const PRIMARY_EXTRACT_TIMEOUT_MS = 20_000;
export const PRIMARY_EXPLAIN_TIMEOUT_MS = 15_000;
export const PRIMARY_COACH_FIRST_TEXT_TIMEOUT_MS = 6_000;
export const COACH_IDLE_TIMEOUT_MS = 20_000;
export const BACKUP_TIMEOUT_MS = 30_000;

export const AI_TIMEOUT_MESSAGE =
  "Gemini is taking too long. Please try again in a minute.";

export const AI_RATE_LIMITED_MESSAGE =
  "The free daily Gemini limit may have been reached. Please try again later. The built-in samples still work.";

export const AI_BUSY_MESSAGE =
  "The AI service is busy right now. Please try again in a minute.";

export const AI_UNAVAILABLE_MESSAGE =
  "The AI service didn't answer. Please try again.";

export interface GeminiAttemptLog {
  model: string;
  attempt: 1 | 2;
  durationMs: number;
  errorCode: string | null;
}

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

function getHttpStatus(err: unknown): number | null {
  if (!err || typeof err !== "object") return null;
  const record = err as { status?: unknown; code?: unknown };
  if (typeof record.status === "number") return record.status;
  if (typeof record.code === "number") return record.code;
  return null;
}

function isNonRetryableClientError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status = getHttpStatus(err);
  if (status === 400 || status === 401 || status === 403) return true;
  const message = (err as { message?: unknown }).message;
  if (typeof message === "string") {
    return /\b(?:400|401|403)\b|INVALID_ARGUMENT|UNAUTHENTICATED|PERMISSION_DENIED/i.test(
      message,
    );
  }
  return false;
}

function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status = getHttpStatus(err);
  if (status === 429) return true;
  const message = (err as { message?: unknown }).message;
  if (typeof message === "string") {
    return /\b429\b|RESOURCE_EXHAUSTED|quota/i.test(message);
  }
  return false;
}

function isServiceBusyError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status = getHttpStatus(err);
  if (status === 503) return true;
  const message = (err as { message?: unknown }).message;
  if (typeof message === "string") {
    return /\b503\b|UNAVAILABLE|high demand/i.test(message);
  }
  return false;
}

function isOtherServerError(err: unknown): boolean {
  const status = getHttpStatus(err);
  return status !== null && status >= 500 && status <= 599;
}

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "TimeoutError" || name === "AbortError";
}

function shouldFallbackToBackup(
  err: unknown,
  timedOut: boolean,
  callerAborted: boolean,
): boolean {
  if (callerAborted) return false;
  if (timedOut) return true;
  if (isNonRetryableClientError(err)) return false;
  if (err instanceof GeminiError) return true;
  if (isRateLimitError(err)) return true;
  if (isServiceBusyError(err)) return true;
  if (isOtherServerError(err)) return true;
  if (isAbortOrTimeoutError(err)) return true;
  return false;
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
  abortNow: () => void;
  resetTimeout: (nextTimeoutMs: number) => void;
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
  let timer: ReturnType<typeof setTimeout> | null = null;

  const armTimer = (ms: number) => {
    if (timer !== null) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      didTimeout = true;
      const timeoutErr = new DOMException(
        "Gemini request timed out",
        "TimeoutError",
      );
      controller.abort(timeoutErr);
    }, ms);
  };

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

  armTimer(timeoutMs);

  const abortNow = () => {
    if (!controller.signal.aborted) {
      controller.abort(new DOMException("Aborted", "AbortError"));
    }
  };

  const resetTimeout = (nextTimeoutMs: number) => {
    if (controller.signal.aborted) return;
    armTimer(nextTimeoutMs);
  };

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
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  };

  return {
    signal: controller.signal,
    timedOut: () => didTimeout,
    callerAborted: () => didCallerAbort,
    abortNow,
    resetTimeout,
    raceWithAbort,
    cleanup,
  };
}

const ALLOWED_MODEL_SET = new Set<string>(ALLOWED_GEMINI_MODELS);

function defaultLogAttempt(entry: GeminiAttemptLog): void {
  console.info(
    JSON.stringify({
      event: "gemini_attempt",
      model: entry.model,
      attempt: entry.attempt,
      duration_ms: entry.durationMs,
      error_code: entry.errorCode ?? "ok",
    }),
  );
}

export function createGeminiService(options: {
  apiKey?: string;
  model?: string;
  backupModel?: string;
  timeoutMs?: number;
  extractTimeoutMs?: number;
  explainTimeoutMs?: number;
  coachFirstTextTimeoutMs?: number;
  coachIdleTimeoutMs?: number;
  backupTimeoutMs?: number;
  onAttemptLog?: (entry: GeminiAttemptLog) => void;
  client?: GeminiClientLike;
}): GeminiService {
  const primaryModel = options.model ?? FIXED_GEMINI_MODEL;
  const backupModel = options.backupModel ?? BACKUP_GEMINI_MODEL;

  if (!ALLOWED_MODEL_SET.has(primaryModel) || !ALLOWED_MODEL_SET.has(backupModel)) {
    throw new Error(
      `Only ${ALLOWED_GEMINI_MODELS.join(" and ")} are allowed Gemini models.`,
    );
  }

  const primaryExtractTimeoutMs =
    options.extractTimeoutMs ?? options.timeoutMs ?? PRIMARY_EXTRACT_TIMEOUT_MS;
  const primaryExplainTimeoutMs =
    options.explainTimeoutMs ?? options.timeoutMs ?? PRIMARY_EXPLAIN_TIMEOUT_MS;
  const primaryCoachFirstTextTimeoutMs =
    options.coachFirstTextTimeoutMs ??
    options.timeoutMs ??
    PRIMARY_COACH_FIRST_TEXT_TIMEOUT_MS;
  const coachIdleTimeoutMs =
    options.coachIdleTimeoutMs ?? options.timeoutMs ?? COACH_IDLE_TIMEOUT_MS;
  const backupTimeoutMs =
    options.backupTimeoutMs ?? options.timeoutMs ?? BACKUP_TIMEOUT_MS;
  const logAttempt = options.onAttemptLog ?? defaultLogAttempt;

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
        retryOptions: {
          attempts: 1,
        },
      },
    }) as unknown as GeminiClientLike;
    return clientInstance;
  }

  async function runUnaryWithBackup<T>(
    primaryTimeoutMs: number,
    externalSignal: AbortSignal | undefined,
    runAttempt: (modelName: string, scope: AbortScope) => Promise<T>,
  ): Promise<T> {
    const attempts: ReadonlyArray<{
      model: string;
      attempt: 1 | 2;
      timeoutMs: number;
    }> = [
      { model: primaryModel, attempt: 1, timeoutMs: primaryTimeoutMs },
      { model: backupModel, attempt: 2, timeoutMs: backupTimeoutMs },
    ];

    let lastError: GeminiError | null = null;

    for (let i = 0; i < attempts.length; i += 1) {
      const { model: attemptModel, attempt, timeoutMs } = attempts[i];
      if (externalSignal?.aborted) {
        throw new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
      }

      const scope = createAbortScope(timeoutMs, externalSignal);
      const startedAt = Date.now();
      try {
        const result = await runAttempt(attemptModel, scope);
        logAttempt({
          model: attemptModel,
          attempt,
          durationMs: Date.now() - startedAt,
          errorCode: null,
        });
        return result;
      } catch (err) {
        const timedOut = scope.timedOut();
        const callerAborted = scope.callerAborted() && !timedOut;
        const geminiErr = toGeminiError(err, timedOut);
        lastError = geminiErr;

        logAttempt({
          model: attemptModel,
          attempt,
          durationMs: Date.now() - startedAt,
          errorCode: callerAborted ? "aborted" : geminiErr.code,
        });

        // Always abort the primary call before starting the backup attempt
        scope.abortNow();

        if (callerAborted) {
          throw new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
        }

        const canFallback =
          i === 0 && shouldFallbackToBackup(err, timedOut, callerAborted);
        if (!canFallback) {
          throw geminiErr;
        }
      } finally {
        scope.cleanup();
      }
    }

    throw (
      lastError ?? new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502)
    );
  }

  async function extract(
    input: ExtractInput,
    callOptions?: GeminiCallOptions,
  ): Promise<LoanTerms> {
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

    return runUnaryWithBackup(
      primaryExtractTimeoutMs,
      callOptions?.signal,
      async (attemptModel, scope) => {
        const client = getClient();
        const response = await scope.raceWithAbort(
          client.models.generateContent({
            model: attemptModel,
            contents: [{ role: "user", parts }],
            config: {
              systemInstruction: EXTRACT,
              responseMimeType: "application/json",
              responseSchema: LOAN_TERMS_RESPONSE_SCHEMA,
              temperature: 0.1,
              // Lowest supported thinking level for Gemini 4 models (MINIMAL returns HTTP 400)
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.LOW,
              },
              abortSignal: scope.signal,
            },
          }),
        );

        const parsed = parseJsonObject(response.text);
        return normalizeLoanTerms(parsed);
      },
    );
  }

  async function explain(
    auditResult: AuditResult,
    language: Language,
    callOptions?: GeminiCallOptions,
  ): Promise<Explanation> {
    const serializedAudit = JSON.stringify(auditResult);
    const systemInstruction = buildExplainPrompt(language);

    return runUnaryWithBackup(
      primaryExplainTimeoutMs,
      callOptions?.signal,
      async (attemptModel, scope) => {
        const client = getClient();
        const response = await scope.raceWithAbort(
          client.models.generateContent({
            model: attemptModel,
            contents: serializedAudit,
            config: {
              systemInstruction,
              responseMimeType: "application/json",
              responseSchema: EXPLANATION_RESPONSE_SCHEMA,
              temperature: 0.2,
              // Lowest supported thinking level for Gemini 4 models (MINIMAL returns HTTP 400)
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.LOW,
              },
              abortSignal: scope.signal,
            },
          }),
        );

        const parsed = parseJsonObject(response.text);
        return normalizeExplanation(parsed);
      },
    );
  }

  async function* coach(
    messages: ChatMessage[],
    auditResult: AuditResult | null,
    mode: "ask" | "roleplay",
    language: Language,
    callOptions?: GeminiCallOptions,
  ): AsyncIterable<string> {
    const contents = messages.map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.text }],
    }));
    const systemInstruction = buildCoachPrompt(mode, language, auditResult);

    const attempts: ReadonlyArray<{
      model: string;
      attempt: 1 | 2;
      timeoutMs: number;
    }> = [
      {
        model: primaryModel,
        attempt: 1,
        timeoutMs: primaryCoachFirstTextTimeoutMs,
      },
      { model: backupModel, attempt: 2, timeoutMs: backupTimeoutMs },
    ];

    let lastError: GeminiError | null = null;
    let sentAnyText = false;

    for (let i = 0; i < attempts.length; i += 1) {
      const { model: attemptModel, attempt, timeoutMs } = attempts[i];
      if (callOptions?.signal?.aborted) {
        return;
      }

      const scope = createAbortScope(timeoutMs, callOptions?.signal);
      const startedAt = Date.now();
      let pendingWhitespace = "";

      try {
        const client = getClient();
        const stream = await scope.raceWithAbort(
          client.models.generateContentStream({
            model: attemptModel,
            contents,
            config: {
              systemInstruction,
              // Lowest supported thinking level for Gemini 4 models (MINIMAL returns HTTP 400)
              thinkingConfig: {
                thinkingLevel: ThinkingLevel.LOW,
              },
              abortSignal: scope.signal,
            },
          }),
        );

        const iterator = stream[Symbol.asyncIterator]();
        while (true) {
          const next = await scope.raceWithAbort(iterator.next());
          if (next.done) break;
          const delta = next.value?.text;
          if (typeof delta !== "string" || delta.length === 0) {
            continue;
          }

          if (!sentAnyText) {
            if (delta.trim().length === 0) {
              pendingWhitespace += delta;
              continue;
            }
            sentAnyText = true;
            // After first text is sent, never switch model and wait up to 20s idle between chunks
            scope.resetTimeout(coachIdleTimeoutMs);
            const firstOutput = pendingWhitespace + delta;
            pendingWhitespace = "";
            yield firstOutput;
          } else {
            scope.resetTimeout(coachIdleTimeoutMs);
            yield delta;
          }
        }

        if (!sentAnyText) {
          throw new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502);
        }

        logAttempt({
          model: attemptModel,
          attempt,
          durationMs: Date.now() - startedAt,
          errorCode: null,
        });
        return;
      } catch (err) {
        const timedOut = scope.timedOut();
        const callerAborted = scope.callerAborted() && !timedOut;
        const geminiErr = toGeminiError(err, timedOut);
        lastError = geminiErr;

        logAttempt({
          model: attemptModel,
          attempt,
          durationMs: Date.now() - startedAt,
          errorCode: callerAborted ? "aborted" : geminiErr.code,
        });

        // Always abort this attempt before starting backup (or exiting)
        scope.abortNow();

        if (callerAborted) {
          return;
        }

        const canFallback =
          i === 0 &&
          !sentAnyText &&
          shouldFallbackToBackup(err, timedOut, callerAborted);

        if (!canFallback) {
          throw geminiErr;
        }
      } finally {
        scope.cleanup();
      }
    }

    throw (
      lastError ?? new GeminiError("ai_unavailable", AI_UNAVAILABLE_MESSAGE, 502)
    );
  }

  return { extract, explain, coach };
}
