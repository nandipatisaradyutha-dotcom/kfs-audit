/**
 * Express API app factory for KFS Audit.
 *
 * Security & privacy safeguards:
 * - Never logs GEMINI_API_KEY, document text, or chat text.
 * - Masks sensitive identifiers before every Gemini call and on extracted text fields.
 * - Re-runs deterministic audit rules on /api/explain, /api/coach, and saved samples.
 * - Aborts in-flight Gemini calls on timeout (45s) or client disconnect (res.on("close")).
 * - Applies CSP in production only, without frame-ancestors, with font-src 'self' data:.
 */

import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import multer from "multer";
import { audit } from "./audit.ts";
import { getConfig, type AppConfig } from "./config.ts";
import { createFakeGeminiService } from "./fakeGemini.ts";
import {
  AI_UNAVAILABLE_MESSAGE,
  GeminiError,
  createGeminiService,
  type GeminiService,
} from "./gemini.ts";
import { createRateLimiter, type RateLimiter } from "./ratelimit.ts";
import { mask } from "./redact.ts";
import { SAMPLES } from "./samples.ts";
import { sanitizeAndMaskLoanTerms } from "./sanitize.ts";
import {
  findSavedCoachAnswer,
  loadSavedCoach,
  type SavedCoachEntry,
} from "./savedCoach.ts";
import {
  isSampleKey,
  loadSavedSamples,
  type SavedSamplesStore,
} from "./savedSamples.ts";
import type { ChatMessage, Language } from "./schemas.ts";

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const ALLOWED_LANGUAGES = new Set<Language>(["en", "hi", "te"]);

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const PRODUCTION_CSP =
  "default-src 'self'; img-src 'self' blob: data:; style-src 'self'; script-src 'self'; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'";

export function hasValidImageMagic(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === "image/jpeg") {
    return (
      buffer.length >= 3 &&
      buffer[0] === 0xff &&
      buffer[1] === 0xd8 &&
      buffer[2] === 0xff
    );
  }
  if (mimeType === "image/png") {
    return buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_MAGIC);
  }
  if (mimeType === "image/webp") {
    return (
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
      buffer.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  return false;
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, "\n").trim();
}

function parseLanguage(value: unknown): Language | null {
  if (value === undefined || value === null) return "en";
  if (typeof value === "string" && ALLOWED_LANGUAGES.has(value as Language)) {
    return value as Language;
  }
  return null;
}

function parseNonNegativeInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function sendGeminiError(res: Response, err: unknown): void {
  if (res.writableEnded) return;
  if (err instanceof GeminiError) {
    res.status(err.status).json({ error: err.code, detail: err.detail });
    return;
  }
  res
    .status(502)
    .json({ error: "ai_unavailable", detail: AI_UNAVAILABLE_MESSAGE });
}

function attachDisconnectAbort(res: Response): {
  signal: AbortSignal;
  isClosed: () => boolean;
} {
  const controller = new AbortController();
  let closed = false;

  res.on("close", () => {
    if (!res.writableEnded) {
      closed = true;
      controller.abort();
    }
  });

  return {
    signal: controller.signal,
    isClosed: () => closed,
  };
}

export interface CreateAppOptions {
  config?: Partial<AppConfig>;
  gemini?: GeminiService;
  rateLimiter?: RateLimiter;
  getSavedSamples?: () => SavedSamplesStore;
  getSavedCoach?: () => SavedCoachEntry[];
}

export function createApp(options: CreateAppOptions = {}): Express {
  const config: AppConfig = {
    ...getConfig(),
    ...options.config,
  };

  const gemini: GeminiService =
    options.gemini ??
    (config.fakeGemini
      ? createFakeGeminiService()
      : createGeminiService({
          apiKey: config.geminiApiKey,
          model: config.geminiModel,
          backupModel: config.backupGeminiModel,
        }));

  const rateLimiter =
    options.rateLimiter ?? createRateLimiter(config.rateLimitPerMinute);

  const getSavedSamples = options.getSavedSamples ?? (() => loadSavedSamples());
  const getSavedCoach = options.getSavedCoach ?? (() => loadSavedCoach());

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: config.maxImageBytes,
      fieldSize: config.maxTextChars * 4 + 1024,
      fields: 10,
      files: 1,
    },
  });

  const app = express();
  app.disable("x-powered-by");

  // Security headers (CSP only in production, without frame-ancestors, font-src 'self' data:)
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (config.isProduction) {
      res.setHeader("Content-Security-Policy", PRODUCTION_CSP);
    }
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    if (req.path.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-store");
    }
    next();
  });

  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      model: config.geminiModel,
      backup_model: config.backupGeminiModel,
      fake: config.fakeGemini,
    });
  });

  // Per-IP sliding window rate limiter applies to all /api/* routes
  app.use("/api", rateLimiter.middleware);

  app.get("/api/samples", (_req: Request, res: Response) => {
    res.json({
      fair: SAMPLES.fair,
      check: SAMPLES.check,
      red_flag: SAMPLES.red_flag,
    });
  });

  app.post("/api/audit", (req: Request, res: Response) => {
    upload.single("image")(req, res, async (uploadErr: unknown) => {
      if (uploadErr) {
        if (uploadErr instanceof multer.MulterError) {
          if (
            uploadErr.code === "LIMIT_FILE_SIZE" ||
            uploadErr.code === "LIMIT_FIELD_VALUE"
          ) {
            res.status(413).json({
              error: "payload_too_large",
              detail:
                uploadErr.code === "LIMIT_FILE_SIZE"
                  ? "Image must be 4 MB or smaller."
                  : "Document text is too long.",
            });
            return;
          }
        }
        res.status(400).json({
          error: "invalid_upload",
          detail: "Could not read the uploaded form data.",
        });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawText = typeof body.text === "string" ? body.text : "";
      const sampleParam = body.sample;
      const file = req.file;

      // 1. Check text length
      if (rawText.length > config.maxTextChars) {
        res.status(413).json({
          error: "payload_too_large",
          detail: "Document text is too long.",
        });
        return;
      }

      // 2-4. Validate uploaded image MIME, size, and magic bytes
      if (file) {
        if (!ALLOWED_IMAGE_MIMES.has(file.mimetype)) {
          res.status(415).json({
            error: "unsupported_media_type",
            detail: "That file isn't a valid image.",
          });
          return;
        }
        if (file.size > config.maxImageBytes || file.buffer.length > config.maxImageBytes) {
          res.status(413).json({
            error: "payload_too_large",
            detail: "Image must be 4 MB or smaller.",
          });
          return;
        }
        if (!hasValidImageMagic(file.buffer, file.mimetype)) {
          res.status(415).json({
            error: "unsupported_media_type",
            detail: "That file isn't a valid image.",
          });
          return;
        }
      }

      const trimmedText = rawText.trim();
      const matchedSampleKey =
        !file &&
        isSampleKey(sampleParam) &&
        (trimmedText.length === 0 ||
          normalizeNewlines(rawText) === normalizeNewlines(SAMPLES[sampleParam]))
          ? sampleParam
          : null;

      // 5. Require text or image (or valid built-in sample key)
      if (!file && trimmedText.length === 0 && matchedSampleKey === null) {
        res.status(422).json({
          error: "invalid_input",
          detail: "Paste the document text or upload a photo.",
        });
        return;
      }

      // Return saved sample terms if available (re-run deterministic audit rules)
      if (matchedSampleKey !== null) {
        const savedEntry = getSavedSamples()[matchedSampleKey];
        if (savedEntry?.terms) {
          const { count: textMaskCount } = mask(SAMPLES[matchedSampleKey]);
          const { terms: cleanTerms, maskedCount: termsMaskCount } =
            sanitizeAndMaskLoanTerms(savedEntry.terms);
          const result = audit(cleanTerms, textMaskCount + termsMaskCount);
          res.json({ ...result, saved: true });
          return;
        }
      }

      // Uploaded photos and pasted text (or unsaved samples) call Gemini live
      const textToSend =
        trimmedText.length > 0
          ? rawText
          : matchedSampleKey !== null
            ? SAMPLES[matchedSampleKey]
            : "";

      const maskedInput =
        textToSend.length > 0 ? mask(textToSend) : { masked: "", count: 0 };

      const { signal, isClosed } = attachDisconnectAbort(res);

      try {
        const extracted = await gemini.extract(
          {
            text: maskedInput.masked || undefined,
            imageBytes: file?.buffer,
            mimeType: file?.mimetype,
          },
          { signal },
        );

        if (isClosed() || res.writableEnded) return;

        const { terms: cleanTerms, maskedCount: termsMaskCount } =
          sanitizeAndMaskLoanTerms(extracted);
        const result = audit(cleanTerms, maskedInput.count + termsMaskCount);
        res.json(result);
      } catch (err) {
        if (isClosed()) return;
        sendGeminiError(res, err);
      }
    });
  });

  app.use("/api", express.json({ limit: "256kb" }));

  // Handle malformed JSON or oversized JSON payloads cleanly
  app.use(
    (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
      if (err && typeof err === "object") {
        const record = err as { type?: unknown; status?: unknown };
        if (record.type === "entity.too.large" || record.status === 413) {
          res.status(413).json({
            error: "payload_too_large",
            detail: "Request body is too large.",
          });
          return;
        }
        if (record.type === "entity.parse.failed" || record.status === 400) {
          res.status(400).json({
            error: "invalid_json",
            detail: "Request body must be valid JSON.",
          });
          return;
        }
      }
      next(err);
    },
  );

  app.post("/api/explain", async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object") {
      res.status(422).json({
        error: "invalid_input",
        detail: "Invalid explain request.",
      });
      return;
    }

    const language = parseLanguage(body.language);
    if (language === null) {
      res.status(422).json({
        error: "invalid_input",
        detail: "Unsupported language.",
      });
      return;
    }

    const rawAudit = body.audit as Record<string, unknown> | undefined;
    if (
      !rawAudit ||
      typeof rawAudit !== "object" ||
      !rawAudit.terms ||
      typeof rawAudit.terms !== "object"
    ) {
      res.status(422).json({
        error: "invalid_input",
        detail: "Audit terms are required.",
      });
      return;
    }

    // Re-run audit rules so the client cannot forge a verdict or numbers
    const { terms: cleanTerms, maskedCount: extraMasked } =
      sanitizeAndMaskLoanTerms(rawAudit.terms);
    const clientMasked = parseNonNegativeInt(rawAudit.masked_items);
    const recomputedAudit = audit(cleanTerms, clientMasked + extraMasked);

    // Return saved English explanation if requested for a built-in sample
    const sampleKey = isSampleKey(body.sample) ? body.sample : null;
    if (sampleKey !== null && language === "en") {
      const savedEntry = getSavedSamples()[sampleKey];
      if (savedEntry?.explanation_en) {
        res.json({ ...savedEntry.explanation_en, saved: true });
        return;
      }
    }

    const { signal, isClosed } = attachDisconnectAbort(res);

    try {
      const explanation = await gemini.explain(recomputedAudit, language, {
        signal,
      });
      if (isClosed() || res.writableEnded) return;
      res.json(explanation);
    } catch (err) {
      if (isClosed()) return;
      sendGeminiError(res, err);
    }
  });

  app.post("/api/coach", async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== "object") {
      res.status(422).json({
        error: "invalid_input",
        detail: "Invalid coach request.",
      });
      return;
    }

    const language = parseLanguage(body.language);
    if (language === null) {
      res.status(422).json({
        error: "invalid_input",
        detail: "Unsupported language.",
      });
      return;
    }

    const mode = body.mode === undefined || body.mode === null ? "ask" : body.mode;
    if (mode !== "ask" && mode !== "roleplay") {
      res.status(422).json({
        error: "invalid_input",
        detail: "Invalid coach mode.",
      });
      return;
    }

    if (
      !Array.isArray(body.messages) ||
      body.messages.length === 0 ||
      body.messages.length > config.maxChatMessages
    ) {
      res.status(422).json({
        error: "invalid_input",
        detail: "Send between 1 and 20 chat messages.",
      });
      return;
    }

    const maskedMessages: ChatMessage[] = [];
    for (const item of body.messages) {
      if (!item || typeof item !== "object") {
        res.status(422).json({
          error: "invalid_input",
          detail: "Each message must have a role and text.",
        });
        return;
      }
      const record = item as Record<string, unknown>;
      if (record.role !== "user" && record.role !== "assistant") {
        res.status(422).json({
          error: "invalid_input",
          detail: "Message role must be user or assistant.",
        });
        return;
      }
      if (typeof record.text !== "string") {
        res.status(422).json({
          error: "invalid_input",
          detail: "Message text must be a string.",
        });
        return;
      }
      const trimmedLen = record.text.trim().length;
      if (trimmedLen < 1 || record.text.length > config.maxChatChars) {
        res.status(422).json({
          error: "invalid_input",
          detail: "Each message must be between 1 and 2000 characters.",
        });
        return;
      }
      maskedMessages.push({
        role: record.role,
        text: mask(record.text).masked,
      });
    }

    if (maskedMessages[maskedMessages.length - 1].role !== "user") {
      res.status(422).json({
        error: "invalid_input",
        detail: "The last message must be from the user.",
      });
      return;
    }

    let recomputedAudit = null;
    if (body.audit !== null && body.audit !== undefined) {
      const rawAudit = body.audit as Record<string, unknown>;
      if (
        typeof rawAudit !== "object" ||
        !rawAudit.terms ||
        typeof rawAudit.terms !== "object"
      ) {
        res.status(422).json({
          error: "invalid_input",
          detail: "Invalid audit object.",
        });
        return;
      }
      const { terms: cleanTerms, maskedCount: extraMasked } =
        sanitizeAndMaskLoanTerms(rawAudit.terms);
      const clientMasked = parseNonNegativeInt(rawAudit.masked_items);
      recomputedAudit = audit(cleanTerms, clientMasked + extraMasked);
    }

    if (mode === "roleplay" && recomputedAudit === null) {
      res.status(422).json({
        error: "invalid_input",
        detail: "Audit a loan first to practise with the lender.",
      });
      return;
    }

    const sampleKey = isSampleKey(body.sample) ? body.sample : null;
    const savedCoachEntry = findSavedCoachAnswer({
      entries: getSavedCoach(),
      savedSamples: getSavedSamples(),
      messages: maskedMessages,
      mode,
      language,
      sampleKey,
      recomputedAudit,
    });

    if (savedCoachEntry) {
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders();
      if (!res.writableEnded) {
        res.write(
          `data: ${JSON.stringify({ delta: savedCoachEntry.answer, saved: true })}\n\n`,
        );
        res.write("event: done\ndata: {}\n\n");
        res.end();
      }
      return;
    }

    let messagesToSend = maskedMessages.slice(-10);
    let firstUserIndex = 0;
    while (
      firstUserIndex < messagesToSend.length &&
      messagesToSend[firstUserIndex].role === "assistant"
    ) {
      firstUserIndex += 1;
    }
    messagesToSend = messagesToSend.slice(firstUserIndex);

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    const { signal, isClosed } = attachDisconnectAbort(res);

    try {
      for await (const delta of gemini.coach(
        messagesToSend,
        recomputedAudit,
        mode,
        language,
        { signal },
      )) {
        if (isClosed() || res.writableEnded) {
          break;
        }
        res.write(`data: ${JSON.stringify({ delta })}\n\n`);
      }

      if (!isClosed() && !res.writableEnded) {
        res.write("event: done\ndata: {}\n\n");
        res.end();
      }
    } catch (err) {
      if (!isClosed() && !res.writableEnded) {
        const payload =
          err instanceof GeminiError
            ? { error: err.code, detail: err.detail }
            : { error: "ai_unavailable", detail: AI_UNAVAILABLE_MESSAGE };
        res.write(`event: error\ndata: ${JSON.stringify(payload)}\n\n`);
        res.end();
      }
    }
  });

  return app;
}
