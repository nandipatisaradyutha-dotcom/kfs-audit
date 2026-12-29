<img src="public/favicon.svg" alt="KFS Audit" width="96" height="96">

# KFS Audit

Know the true cost of a loan before you sign.

- **Live app:** https://kfs-audit.ai.studio
- **Repository:** https://github.com/nandipatisaradyutha-dotcom/kfs-audit
- **Architecture:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Licence:** [MIT](LICENSE)

## The problem

Loan offers, sanction letters, and loan-app screens often highlight a low monthly or headline interest rate while deducting processing fees, insurance, or platform charges upfront. That makes it hard for a borrower to know the real yearly cost (APR) before agreeing.

> Loans and advances were the largest category of complaints to RBI Ombudsman offices in FY 2023-24, 29.01 per cent (RBI, Annual Report of the Ombudsman Scheme 2023-24)

## How it works

KFS Audit is a mobile-first web app in **English, Hindi, and Telugu** that pairs Gemini 4 document reading with plain, deterministic maths:

1. **Provide a loan document** — upload or take a photo (JPG, PNG, or WebP), paste the text of a Key Fact Statement (KFS), sanction letter, or loan-app offer, or try one of the three fictional sample documents.
2. **Cover private details in photos** — drag solid black rectangles over any ID, account, or phone number using touch, mouse, or keyboard (**Undo** and **Remove covers** included). Before upload, the browser shrinks the photo to at most 1600 px on the longest side and burns the covers into a JPEG (quality 0.82).
3. **Mask sensitive numbers in text** — before calling Gemini, the server replaces email, PAN, card, Aadhaar, phone, and bank account number patterns with bracketed placeholders.
4. **Extract terms, then calculate deterministically** — Gemini reads the document into structured JSON (`LoanTerms`). Our TypeScript code—not the AI—calculates the EMI (when missing), upfront fees, net cash received, total repayment, total cost, true APR, effective yearly rate, findings, and verdict (`FAIR`, `CHECK_THIS`, or `RED_FLAG`).
5. **Loan Lens** — on the opening screen, move the magnifying glass over a fictional loan offer to reveal the cash received, upfront fees, and true APR underneath.
6. **Bargain mode** — after an audit with upfront fees, lower or waive individual fees in the browser to see the new true APR live and generate a ready message for the lender.
7. **Explain in your language** — press the explain button to get a plain-language summary, what looks fair, what is worth checking, and three polite questions to ask the lender.
8. **Loan coach (Ask & Practise)** — stream short answers to general loan questions (available even before an audit) or questions grounded in your current audit, or switch to **Practise with the lender** to rehearse asking about fees and APR with a translated `Coach tip:` line after each reply.

## Gemini 4 features used

All Gemini calls run strictly on the Node.js server via `@google/genai`, using **`gemini-4-hydrogen`** as the primary model, **`gemini-helium`** as the backup model (both from the Gemini 4 family, with separate free limits), and a server secret `GEMINI_API_KEY`:

- **Multimodal extraction with structured JSON** (`POST /api/audit`): `ai.models.generateContent` reads image and/or text input with `responseMimeType: "application/json"` and `responseSchema` matching `LoanTerms`.
- **Structured plain-language explanation** (`POST /api/explain`): `ai.models.generateContent` turns the server-recomputed audit into JSON with a summary, fair points, items to check, and three questions for the lender in English, Hindi, or Telugu.
- **Streaming Loan coach** (`POST /api/coach`): `ai.models.generateContentStream` streams incremental text over Server-Sent Events (SSE) for both **Ask** and **Practise with the lender** modes, sending only the last 10 masked messages and keeping replies concise and in plain text.
- **Fast low-thinking configuration**: all three calls (`extract`, `explain`, and `coach`) pass `thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }`, the lowest supported thinking level for `gemini-4-hydrogen`, to reduce response latency.
- **Primary + single backup failover, SDK retries disabled**: SDK retries are turned off (`retryOptions: { attempts: 1 }`). Each action tries `gemini-4-hydrogen` first (`20 s` for extract, `15 s` for explain, `6 s` to first non-empty text for coach). If the primary returns `503`, `429`, another `5xx`, or gives no useful output in time, the primary request is aborted and one backup attempt runs on `gemini-helium` (up to `30 s`). Errors `400`, `401`, and `403` never fall back. Coach never switches model after sending text to the user (idle timeout `20 s` between chunks). At most two model calls run per user action, and both models are exposed via `/health` (`model` and `backup_model`). Distinct user-facing errors are returned for timeout (504), daily quota limit (429), and peak-demand busy responses (503).

## Privacy

- **Gemini free-tier notice:** Gemini's free tier may use submitted content to improve Google's products. **Use sample or covered documents only.**
- **Photos are not masked automatically:** text inside uploaded photos is not redacted by code. You must cover private details yourself with the black-rectangle cover tool before pressing **Audit this loan**.
- **Automatic text and chat masking:** pasted document text and every chat message are masked on the server for email, PAN, card, Aadhaar, phone, and account number patterns before they are sent to Gemini. Text fields Gemini reads from a photo are masked after reading, before they are shown or sent on.
- **Nothing is stored or logged:** KFS Audit has no database, no login, no server-side persistence for user documents or chats, and does not log the API key, document text, or chat messages.

## How to run and test

Requirements: Node.js 22+ and npm.

```bash
npm install
```

Copy `.env.example` to `.env` if running locally and configure:

- `GEMINI_API_KEY` — set as a server secret in AI Studio (or in local `.env`, which is git-ignored).
- `FAKE_GEMINI=1` — optional offline demo mode using sample responses without calling Gemini.

Common commands:

```bash
# Development server (Express + Vite middleware on port 3000)
npm run dev

# Run the automated test suite (Vitest, with Gemini always mocked)
npm test

# Type-check with TypeScript
npm run lint

# Production build (client bundle + server bundle)
npm run build

# Run the production server
npm start
```

Tests never call the real Gemini API.

## Limitations

- **Rules of thumb, not RBI limits:** the audit thresholds (APR gap, fee share, very high APR, EMI mismatch) are this app's own heuristics for what to ask a lender about, not regulatory limits. KFS Audit does not give financial advice. Always confirm terms with the lender in writing.
- **Sample documents are fictional:** Nilgiri Example Bank, Kaveri Example Finance, and RupeeLeaf Demo App are invented examples.
- **Saved sample results:** the three built-in sample audits, their English explanations (`saved-samples.json`, with deterministic audit rules re-run on them), and nine of the suggested English coach questions (`saved-coach.json`) use saved Gemini 4 answers labelled as saved so you can explore the app without using your Gemini quota. Photos, edited text, typed or follow-up coach questions, and Hindi/Telugu replies call Gemini live.
- **Daily Gemini quota:** the free tier has a limit of **20 Gemini requests a day** per model (`gemini-4-hydrogen` and `gemini-helium` have separate free limits).
- **Peak-time demand:** Gemini can occasionally be busy at peak times and return a temporary 503 error; KFS Audit tries the backup model `gemini-helium` once and stops if both fail.
- **Translation review:** the Hindi and Telugu UI strings have **not yet been reviewed by a native speaker**.
- **Assumptions in the APR maths:** upfront fees are treated as deducted at disbursal with equal monthly EMIs starting one month later. Real loans with moratoriums, step-up EMIs, floating rates, or daily reducing balances may differ slightly.
- **Masking is pattern-based:** it can miss numbers written in unusual formats, so remove or cover private details yourself before using a document.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the system diagram, request flow, APR assumptions, and security checklist.
