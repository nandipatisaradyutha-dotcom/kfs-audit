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
5. **Explain in your language** — press the explain button to get a plain-language summary, what looks fair, what is worth checking, and three polite questions to ask the lender.
6. **Loan coach (Ask & Practise)** — stream short answers to general loan questions (available even before an audit) or questions grounded in your current audit, or switch to **Practise with the lender** to rehearse asking about fees and APR with a translated `Coach tip:` line after each reply.

## Gemini 4 features used

All Gemini calls run strictly on the Node.js server via `@google/genai`, using model **`gemini-4-hydrogen`** and a server secret `GEMINI_API_KEY`:

- **Multimodal extraction with structured JSON** (`POST /api/audit`): `ai.models.generateContent` reads image and/or text input with `responseMimeType: "application/json"` and `responseSchema` matching `LoanTerms`.
- **Structured plain-language explanation** (`POST /api/explain`): `ai.models.generateContent` turns the server-recomputed audit into JSON with a summary, fair points, items to check, and three questions for the lender in English, Hindi, or Telugu.
- **Streaming Loan coach** (`POST /api/coach`): `ai.models.generateContentStream` streams incremental text over Server-Sent Events (SSE) for both **Ask** and **Practise with the lender** modes, sending only the last 10 masked messages and keeping replies concise and in plain text.
- **Fast low-thinking configuration**: all three calls (`extract`, `explain`, and `coach`) pass `thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }`, the lowest supported thinking level for `gemini-4-hydrogen`, to reduce response latency.
- **Bounded calls, no hidden retries**: every Gemini call is wrapped in a 45-second `AbortController` timeout with no automatic retries, and returns distinct user-facing errors for timeout (504), daily quota limit (429), and peak-demand busy responses (503).

## Privacy

- **Gemini free-tier notice:** Gemini's free tier may use submitted content to improve Google's products. **Use sample or covered documents only.**
- **Photos are not masked automatically:** text inside uploaded photos is not redacted by code. You must cover private details yourself with the black-rectangle cover tool before pressing **Audit this loan**.
- **Automatic text and chat masking:** pasted document text, extracted free-text fields from photos, and every chat message sent to the coach are masked server-side for email, PAN, card, Aadhaar, phone, and account number patterns before leaving the app.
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
- **Saved sample results:** the three built-in sample audits show saved Gemini 4 results from `saved-samples.json` (with deterministic audit rules re-run on them) so you can explore the app without using your Gemini quota. Uploaded photos, edited/pasted text, coach chats, and non-English explanations always call Gemini live.
- **Daily Gemini quota:** the free tier has a limit of **20 Gemini requests a day**.
- **Peak-time demand:** Gemini can occasionally be busy at peak times and return a temporary 503 error; KFS Audit does not retry automatically.
- **Translation review:** the Hindi and Telugu UI strings have **not yet been reviewed by a native speaker**.
- **Assumptions in the APR maths:** upfront fees are treated as deducted at disbursal with equal monthly EMIs starting one month later. Real loans with moratoriums, step-up EMIs, floating rates, or daily reducing balances may differ slightly.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the system diagram, request flow, APR assumptions, and security checklist.
