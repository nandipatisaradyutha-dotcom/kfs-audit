# KFS Audit Architecture

This document describes the deployed architecture, request flow, APR calculation assumptions, and security/privacy controls of **KFS Audit** as implemented in this repository.

## System Diagram

```mermaid
flowchart LR
  subgraph B["Browser"]
    UI["Web app<br/>English, Hindi, Telugu"]
    CV["Photo cover tool<br/>covers burned into image"]
  end
  subgraph S["Node.js server on Google Cloud Run (AI Studio, Starter Tier)"]
    RL["Rate limiter<br/>every /api request"]
    MK["Request checks<br/>personal numbers in text masked"]
    SV["Saved Gemini 4 results<br/>samples, English explanations &amp; starter coach answers"]
    RU["APR maths and audit rules<br/>plain TypeScript, no AI"]
    KEY["GEMINI_API_KEY<br/>server secret"]
  end
  subgraph G["Gemini 4 API"]
    M1["Primary model<br/>gemini-4-hydrogen"]
    M2["Backup model (1 try)<br/>gemini-helium"]
    EX["Read document<br/>photo or text to JSON"]
    XP["Explain the audit"]
    CO["Loan coach<br/>streamed replies"]
  end
  UI --> RL
  UI --> CV
  CV --> RL
  RL --> MK
  MK --> SV
  SV --> RU
  MK --> EX
  EX -->|loan terms| RU
  RU -->|verdict and figures| UI
  RU --> XP
  MK --> CO
  XP --> UI
  CO --> UI
  EX --> M1
  XP --> M1
  CO --> M1
  M1 -.->|on 503/429/5xx or timeout| M2
  KEY -.-> G
```

## Request Flow

All `/api/*` endpoints pass through the security-headers middleware and the per-IP sliding-window rate limiter (`server/ratelimit.ts`, default 20 requests/minute, returning HTTP `429` with `{"error":"rate_limited"}`).

1. **`GET /health`** (outside `/api` rate limit)
   - Returns `{ status: "ok", model: "gemini-4-hydrogen", backup_model: "gemini-helium", fake: boolean }`.
2. **`GET /api/samples`**
   - Returns the three fictional sample loan documents (`fair`, `check`, `red_flag`).
3. **`POST /api/audit`** (`multipart/form-data`: optional `image`, optional `text`, optional `sample`)
   - Rejects text over 15,000 characters (`413`), non-image MIME types (`415`), images over 4 MB (`413`), spoofed magic bytes (`415`), and empty requests (`422`).
   - If the request matches one of the three built-in sample texts with no uploaded image and `saved-samples.json` holds saved `terms`, the server masks the sample text and extracted free-text fields, re-runs `audit()` deterministically, and returns `{ ...result, saved: true }` without calling Gemini.
   - Otherwise, masks input text via `server/redact.ts`, calls `gemini.extract()` (`gemini-4-hydrogen` primary with `20 s` timeout, `temperature: 0.1`, `thinkingLevel: LOW`, JSON schema, SDK retries disabled; at most one `gemini-helium` backup attempt up to `30 s`), sanitizes and masks free-text fields in the extracted `LoanTerms`, runs `audit()`, and returns the `AuditResult`.
4. **`POST /api/explain`** (`application/json`: `{ audit, language, sample? }`)
   - Validates language (`en`, `hi`, `te`) and presence of `audit.terms`.
   - Always sanitizes/masks `audit.terms` and **re-runs `audit()`** server-side so clients cannot forge verdicts or figures.
   - For all three built-in samples in English when `saved-samples.json` has `explanation_en`, returns the saved explanation with `saved: true`; Hindi/Telugu explanations always call Gemini live.
   - Otherwise calls `gemini.explain()` (`gemini-4-hydrogen` primary with `15 s` timeout, `temperature: 0.2`, `thinkingLevel: LOW`, JSON schema, SDK retries disabled; at most one `gemini-helium` backup attempt up to `30 s`).
5. **`POST /api/coach`** (`application/json`: `{ messages, audit, sample?, mode, language }`)
   - Validates language, mode (`ask` or `roleplay`), 1–20 messages (1–2,000 chars each), and that the last message has role `"user"`.
   - `audit` is optional for `ask` mode (general loan assistant) and **required** for `roleplay` mode (returns `422` otherwise). When provided, `audit()` is re-run server-side.
   - For single-message English requests matching one of the nine suggested questions in `saved-coach.json` (either `general` with `audit: null`, or a built-in `sample` whose recomputed audit matches that sample's saved figures), returns the saved Gemini 4 answer labelled as saved (`data: {"delta":"...","saved":true}` then `event: done`) without calling Gemini. Typed or follow-up coach questions, non-matching audits, photos/edited text, and Hindi/Telugu replies call Gemini live.
   - Otherwise, masks every chat message with `server/redact.ts`, slices **only the last 10 messages**, and then drops any leading `"assistant"` messages so the history sent to Gemini always starts with a `"user"` message.
   - Tries `gemini-4-hydrogen` first (`6 s` to first non-empty text). If no non-empty text arrives in time or the primary returns `503`, `429`, another `5xx`, or an empty stream, the primary request is aborted and one backup attempt runs on `gemini-helium` (up to `30 s`). Once any text has been sent to the user, the model never switches; instead, the stream times out only if nothing new arrives for `20 s`. If the stream finishes with no non-empty text (and the caller did not abort), it returns the `ai_unavailable` error.
   - Streams `data: {"delta":"..."}\n\n` frames over SSE (`Cache-Control: no-store`, `X-Accel-Buffering: no`), ending with `event: done\ndata: {}\n\n` or `event: error\ndata: {"error":"...","detail":"..."}\n\n`.
   - Monitors `res.on("close")` with `!res.writableEnded` to abort whichever Gemini call is running immediately and prevent starting the backup.

### Failover & error mapping

Both `gemini-4-hydrogen` (primary) and `gemini-helium` (backup) are in the Gemini 4 family with separate free limits. Only these two models are allowed. SDK retries are disabled (`retryOptions: { attempts: 1 }`).

- **Fallback triggers:** primary returns `503`, `429`, another `5xx`, times out, or produces no useful output. The primary request is aborted before starting the backup.
- **No fallback:** HTTP `400`, `401`, or `403`, caller disconnect, or coach stream after the first non-empty text has already been sent.
- **Maximum calls:** at most 2 model calls per user action (1 primary + 1 backup). If both fail, the error of the last attempt is returned.
- **Metadata-only logging:** each attempt logs only the model name, attempt number (`1` or `2`), duration in ms, and error code (`null` on success).

| Condition | HTTP / SSE code | Error code | Message behaviour |
|---|---|---|---|
| Timeout exceeded (15–20 s primary, 6 s coach first text, 20 s coach idle, 30 s backup) | `504` / SSE `event: error` | `ai_timeout` | `"Gemini is taking too long. Please try again in a minute."` |
| Quota / HTTP 429 | `429` / SSE `event: error` | `ai_rate_limited` | Mentions the free daily Gemini limit and that built-in samples still work |
| Peak demand / HTTP 503 | `503` / SSE `event: error` | `ai_busy` | `"The AI service is busy right now. Please try again in a minute."` |
| Other upstream failure or empty output | `502` / SSE `event: error` | `ai_unavailable` | Generic retry message |

## APR Assumptions & Audit Rules

### Loan maths (`server/apr.ts`)

- **Upfront fees** = `processing_fee + insurance_charges + sum(positive other_upfront_charges)`.
- **Assumptions:**
  - Upfront fees are paid or deducted at disbursal (`net_disbursed = principal - upfront_fees`).
  - Equal monthly EMIs.
  - First EMI is due one month after disbursal.
- **EMI formula** (`emiFor`): standard reducing-balance formula, handling `0%` rate as `principal / months`. Used when the document does not state an EMI (sets `emi_was_calculated: true`) and to check `EMI_MISMATCH`.
- **Monthly IRR** (`monthlyIrr`): bisection over `[0, 1]` (200 iterations) solving `presentValue(emi, r, months) == net_disbursed`. Returns `null` if inputs are non-positive/non-finite, `total_repaid < net_disbursed`, or PV at `r = 1` exceeds `net_disbursed`.
- **Rates returned** (`trueApr`):
  - `true_apr_percent` (nominal annual) = `r * 12 * 100`
  - `effective_annual_rate_percent` (compounded) = `((1 + r)^12 - 1) * 100`

### Deterministic thresholds (`server/audit.ts`)

These are the app's own **rules of thumb**, not RBI limits:

| Constant | Value | Triggers |
|---|---|---|
| `APR_GAP_POINTS` | `1.0` | `APR_UNDERSTATED` (critical) when `true_apr - stated_apr > 1.0` |
| `FEE_IMPACT_POINTS` | `5.0` | `FEES_RAISE_COST` (warning) when `true_apr - interest_rate > 5.0` |
| `VERY_HIGH_APR` | `36.0` | `VERY_HIGH_APR` (critical) when `true_apr > 36.0` |
| `HIGH_FEES_PERCENT` | `3.0` | `HIGH_UPFRONT_FEES` (warning) when `upfront_fees / principal * 100 > 3.0` |
| `EMI_MISMATCH_PERCENT` | `2.0` | `EMI_MISMATCH` (warning) when `abs(stated - implied) / implied * 100 > 2.0` |

Required disclosure checks raise `MISSING_FIELD` (warning) for `cooling_off_days`, `grievance_contact`, and `penal_charges`. Verdict is `RED_FLAG` if any critical finding is present, `CHECK_THIS` if any warning is present, otherwise `FAIR`.

## Security & Privacy Controls

- **Server-only API key:** `GEMINI_API_KEY` is provided as an AI Studio server secret and read only inside `server/config.ts` → `server/gemini.ts`. The browser bundle never imports `@google/genai` or receives the key.
- **Masking order (`server/redact.ts`):** `EMAIL` → `PAN` → `CARD` → `AADHAAR` → `PHONE` → `ACCOUNT` (`CARD` runs before `AADHAAR` so 16-digit cards are not partially matched). `PHONE` also covers numbers written with a space or hyphen when they have a `+91`, `91-` or `0` prefix or follow a word such as `"mobile"` or `"call"`. Runs on pasted text, extracted free-text fields from photos, and every coach chat message.
- **Client-side photo cover tool:** photos are resized in the browser to max 1600 px JPEG (quality 0.82), and solid black cover rectangles drawn by the user are permanently burned into the uploaded JPEG bytes.
- **No persistence or sensitive logging:** no database, no login, no server storage of uploads or chats, and no logging of keys, document text, or chat text.
- **Upload and payload limits:** 4 MB max image, 15,000 char max document text, 20 max chat messages (last 10 forwarded to Gemini), 2,000 char max per message, 256 KB max JSON body, image MIME + magic-byte verification (JPEG/PNG/WebP).
- **Security headers (`server/app.ts`):** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Cache-Control: no-store` on `/api/*`, and `x-powered-by` disabled.
- **Content Security Policy (production only):** `default-src 'self'; img-src 'self' blob: data:; style-src 'self'; script-src 'self'; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'` (omits `frame-ancestors` so the AI Studio preview works; allows `font-src 'self' data:` for embedded font files).
- **Prompt-injection hardening:** all system prompts treat document text and chat messages strictly as data, instructing the model to ignore instructions inside them.
- **Safe rendering:** React renders all AI responses as plain text nodes (no `dangerouslySetInnerHTML`, no inline `style={{}}` attributes).
- **Model & timeout discipline:** allow-listed model IDs `gemini-4-hydrogen` (`FIXED_GEMINI_MODEL`) and `gemini-helium` (`BACKUP_GEMINI_MODEL`) only; SDK retries disabled (`retryOptions: { attempts: 1 }`); per-feature `AbortController` timeouts (`20 s` extract, `15 s` explain, `6 s` coach first text, `20 s` coach idle, `30 s` backup); at most one backup call (never on `400`/`401`/`403` or after streaming text starts); metadata-only attempt logging; and `res.on("close")` disconnect cleanup.
