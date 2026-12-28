# KFS Audit Architecture

This document describes the deployed architecture, request flow, APR calculation assumptions, and security/privacy controls of **KFS Audit** as implemented in this repository.

## System Diagram

```mermaid
flowchart LR
  subgraph Browser["Browser (React + TypeScript)"]
    UI["UI (English / Hindi / Telugu)\nNo API key, no storage"]
    Cover["Image Prep & Cover Canvas\nMax 1600 px JPEG (0.82)\nSolid black covers burned in"]
    SSEClient["Fetch + ReadableStream\nSSE Coach Client"]
    UI --> Cover
    UI --> SSEClient
  end

  subgraph Server["Node.js Server (Google Cloud Run · AI Studio Starter Tier)"]
    Headers["Security Headers\n(Prod CSP, nosniff, no-referrer,\nPermissions-Policy, no-store)"]
    RL["Per-IP Rate Limiter\n(/api/*, sliding window)"]
    Static["Static Assets (dist/)\n& GET /health"]
    SamplesAPI["GET /api/samples"]
    AuditAPI["POST /api/audit\nValidate MIME, 4 MB & magic bytes\nCheck saved-samples.json"]
    ExplainAPI["POST /api/explain\nRe-run audit rules\nCheck saved English explanation"]
    CoachAPI["POST /api/coach\nMask chat, slice last 10\nSSE stream + disconnect abort"]
    Mask["redact.ts\nMask EMAIL, PAN, CARD,\nAADHAAR, PHONE, ACCOUNT"]
    Rules["apr.ts + audit.ts\nDeterministic EMI, IRR,\nTrue APR & Verdict"]
    Secret["AI Studio Server Secret\nGEMINI_API_KEY (env)"]

    Headers --> Static
    Headers --> RL
    RL --> SamplesAPI
    RL --> AuditAPI
    RL --> ExplainAPI
    RL --> CoachAPI
    AuditAPI --> Mask
    Mask --> Rules
    ExplainAPI --> Rules
    CoachAPI --> Mask
  end

  subgraph Gemini["Gemini 4 API (gemini-4-hydrogen)"]
    Extract["generateContent\nEXTRACT + LoanTerms schema\nthinkingLevel: LOW · 45s timeout"]
    Explain["generateContent\nEXPLAIN + Explanation schema\nthinkingLevel: LOW · 45s timeout"]
    Coach["generateContentStream\nASK / ROLEPLAY prompt\nthinkingLevel: LOW · 45s timeout"]
  end

  UI -->|"GET /health"| Headers
  UI -->|"GET /api/samples"| Headers
  Cover -->|"POST /api/audit (multipart)"| Headers
  UI -->|"POST /api/explain (JSON)"| Headers
  SSEClient -->|"POST /api/coach (JSON)"| Headers

  AuditAPI -->|"Masked text / covered photo"| Extract
  Extract -->|"Structured JSON → maskLoanTerms"| Rules
  ExplainAPI -->|"Recomputed AuditResult"| Explain
  CoachAPI -->|"Last 10 masked messages"| Coach
  Coach -.->|"SSE delta / done / error"| SSEClient

  Secret -.->|"Server-side auth only"| Extract
  Secret -.->|"Server-side auth only"| Explain
  Secret -.->|"Server-side auth only"| Coach
```

## Request Flow

All `/api/*` endpoints pass through the security-headers middleware and the per-IP sliding-window rate limiter (`server/ratelimit.ts`, default 20 requests/minute, returning HTTP `429` with `{"error":"rate_limited"}`).

1. **`GET /health`** (outside `/api` rate limit)
   - Returns `{ status: "ok", model: "gemini-4-hydrogen", fake: boolean }`.
2. **`GET /api/samples`**
   - Returns the three fictional sample loan documents (`fair`, `check`, `red_flag`).
3. **`POST /api/audit`** (`multipart/form-data`: optional `image`, optional `text`, optional `sample`)
   - Rejects text over 15,000 characters (`413`), non-image MIME types (`415`), images over 4 MB (`413`), spoofed magic bytes (`415`), and empty requests (`422`).
   - If the request matches one of the three built-in sample texts with no uploaded image and `saved-samples.json` holds saved `terms`, the server masks the sample text and extracted free-text fields, re-runs `audit()` deterministically, and returns `{ ...result, saved: true }` without calling Gemini.
   - Otherwise, masks input text via `server/redact.ts`, calls `gemini.extract()` (`gemini-4-hydrogen`, `temperature: 0.1`, `thinkingLevel: LOW`, JSON schema, 45 s `AbortController` timeout, no retries), sanitizes and masks free-text fields in the extracted `LoanTerms`, runs `audit()`, and returns the `AuditResult`.
4. **`POST /api/explain`** (`application/json`: `{ audit, language, sample? }`)
   - Validates language (`en`, `hi`, `te`) and presence of `audit.terms`.
   - Always sanitizes/masks `audit.terms` and **re-runs `audit()`** server-side so clients cannot forge verdicts or figures.
   - For built-in samples in English when `saved-samples.json` has `explanation_en`, returns the saved explanation with `saved: true`.
   - Otherwise calls `gemini.explain()` (`gemini-4-hydrogen`, `temperature: 0.2`, `thinkingLevel: LOW`, JSON schema, 45 s timeout, no retries).
5. **`POST /api/coach`** (`application/json`: `{ messages, audit, mode, language }`)
   - Validates language, mode (`ask` or `roleplay`), 1–20 messages (1–2,000 chars each), and that the last message has role `"user"`.
   - `audit` is optional for `ask` mode (general loan assistant) and **required** for `roleplay` mode (returns `422` otherwise). When provided, `audit()` is re-run server-side.
   - Masks every chat message with `server/redact.ts` and slices **only the last 10 messages** before sending to Gemini.
   - Streams `data: {"delta":"..."}\n\n` frames over SSE (`Cache-Control: no-store`, `X-Accel-Buffering: no`), ending with `event: done\ndata: {}\n\n` or `event: error\ndata: {"error":"...","detail":"..."}\n\n`.
   - Monitors `res.on("close")` with `!res.writableEnded` to abort the in-flight Gemini stream immediately if the browser disconnects.

### Error mapping

| Condition | HTTP / SSE code | Error code | Message behaviour |
|---|---|---|---|
| 45 s timeout exceeded | `504` / SSE `event: error` | `ai_timeout` | `"Gemini is taking too long. Please try again in a minute."` |
| Quota / HTTP 429 | `429` / SSE `event: error` | `ai_rate_limited` | Mentions the free daily Gemini limit and that built-in samples still work |
| Peak demand / HTTP 503 | `503` / SSE `event: error` | `ai_busy` | `"The AI service is busy right now. Please try again in a minute."` |
| Other upstream failure | `502` / SSE `event: error` | `ai_unavailable` | Generic retry message |

No Gemini call is ever retried automatically.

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
| `EMI_MISMATCH_PERCENT` | `2.0` | `EMI_MISMATCH` (warning) when `|stated - implied| / implied * 100 > 2.0` |

Required disclosure checks raise `MISSING_FIELD` (warning) for `cooling_off_days`, `grievance_contact`, and `penal_charges`. Verdict is `RED_FLAG` if any critical finding is present, `CHECK_THIS` if any warning is present, otherwise `FAIR`.

## Security & Privacy Controls

- **Server-only API key:** `GEMINI_API_KEY` is provided as an AI Studio server secret and read only inside `server/config.ts` → `server/gemini.ts`. The browser bundle never imports `@google/genai` or receives the key.
- **Masking order (`server/redact.ts`):** `EMAIL` → `PAN` → `CARD` → `AADHAAR` → `PHONE` → `ACCOUNT` (`CARD` runs before `AADHAAR` so 16-digit cards are not partially matched). Runs on pasted text, extracted free-text fields from photos, and every coach chat message.
- **Client-side photo cover tool:** photos are resized in the browser to max 1600 px JPEG (quality 0.82), and solid black cover rectangles drawn by the user are permanently burned into the uploaded JPEG bytes.
- **No persistence or sensitive logging:** no database, no login, no server storage of uploads or chats, and no logging of keys, document text, or chat text.
- **Upload and payload limits:** 4 MB max image, 15,000 char max document text, 20 max chat messages (last 10 forwarded to Gemini), 2,000 char max per message, 256 KB max JSON body, image MIME + magic-byte verification (JPEG/PNG/WebP).
- **Security headers (`server/app.ts`):** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, `Cache-Control: no-store` on `/api/*`, and `x-powered-by` disabled.
- **Content Security Policy (production only):** `default-src 'self'; img-src 'self' blob: data:; style-src 'self'; script-src 'self'; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'` (omits `frame-ancestors` so the AI Studio preview works; allows `font-src 'self' data:` for embedded font files).
- **Prompt-injection hardening:** all system prompts treat document text and chat messages strictly as data, instructing the model to ignore instructions inside them.
- **Safe rendering:** React renders all AI responses as plain text nodes (no `dangerouslySetInnerHTML`, no inline `style={{}}` attributes).
- **Model & timeout discipline:** fixed model ID `gemini-4-hydrogen` (`FIXED_GEMINI_MODEL`), 45-second `AbortController` timeout on every call, no automatic retries, and `res.on("close")` disconnect cleanup.
