import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PRODUCTION_CSP, createApp } from "../server/app.ts";
import { audit } from "../server/audit.ts";
import {
  AI_BUSY_MESSAGE,
  AI_RATE_LIMITED_MESSAGE,
  AI_TIMEOUT_MESSAGE,
  GeminiError,
  type GeminiService,
} from "../server/gemini.ts";
import { createRateLimiter } from "../server/ratelimit.ts";
import { mask } from "../server/redact.ts";
import { SAMPLES, SAMPLE_TERMS } from "../server/samples.ts";
import { sanitizeAndMaskLoanTerms } from "../server/sanitize.ts";
import type { SavedSamplesStore } from "../server/savedSamples.ts";
import { loadSavedCoach, type SavedCoachEntry } from "../server/savedCoach.ts";
import { Verdict } from "../server/schemas.ts";
import en from "../src/i18n/en.json";

const VALID_PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);

let activeServers: http.Server[] = [];

async function startTestApp(
  options: Parameters<typeof createApp>[0] = {},
): Promise<{ baseUrl: string; server: http.Server }> {
  const app = createApp({
    config: { fakeGemini: true, isProduction: false, ...options.config },
    ...options,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  activeServers.push(server);
  const address = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${address.port}`, server };
}

afterEach(async () => {
  await Promise.all(
    activeServers.map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
  activeServers = [];
});

describe("saved-samples.json", () => {
  it("contains valid saved sample entries that audit to FAIR 12.20, CHECK_THIS 15.93, and RED_FLAG 84.41", () => {
    const filePath = path.resolve(process.cwd(), "saved-samples.json");
    expect(fs.existsSync(filePath)).toBe(true);
    const saved = JSON.parse(
      fs.readFileSync(filePath, "utf-8"),
    ) as SavedSamplesStore;

    expect(saved && typeof saved === "object" && !Array.isArray(saved)).toBe(
      true,
    );

    const expectations: Array<{
      key: keyof typeof SAMPLES;
      verdict: Verdict;
      apr: number;
    }> = [
      { key: "fair", verdict: Verdict.FAIR, apr: 12.2 },
      { key: "check", verdict: Verdict.CHECK_THIS, apr: 15.93 },
      { key: "red_flag", verdict: Verdict.RED_FLAG, apr: 84.41 },
    ];

    for (const expected of expectations) {
      const entry = saved[expected.key];
      expect(entry?.terms, `missing terms for ${expected.key}`).toBeDefined();

      const textMask = mask(SAMPLES[expected.key]).count;
      const cleaned = sanitizeAndMaskLoanTerms(entry!.terms);
      const result = audit(cleaned.terms, textMask + cleaned.maskedCount);

      expect(result.verdict).toBe(expected.verdict);
      expect(result.numbers.true_apr_percent).toBeCloseTo(expected.apr, 2);

      if (entry?.explanation_en) {
        expect(typeof entry.explanation_en.summary).toBe("string");
        expect(entry.explanation_en.summary.length).toBeGreaterThan(0);
        expect(Array.isArray(entry.explanation_en.looks_fair)).toBe(true);
        expect(Array.isArray(entry.explanation_en.worth_checking)).toBe(true);
        expect(entry.explanation_en.questions_for_lender).toHaveLength(3);
      }
    }

    expect(saved.fair?.explanation_en).toBeDefined();
    expect(saved.check?.explanation_en).toBeDefined();
    expect(saved.red_flag?.explanation_en).toBeDefined();
  });
});

describe("saved-coach.json", () => {
  it("loads 9 valid entries and matches every question to the right English starter group", () => {
    const filePath = path.resolve(process.cwd(), "saved-coach.json");
    expect(fs.existsSync(filePath)).toBe(true);
    const entries = loadSavedCoach(filePath);
    expect(entries).toHaveLength(9);

    const generalStarters = Object.values(en.coach.startersGeneral);
    const auditedStarters = Object.values(en.coach.startersAudited);
    const roleplayStarters = Object.values(en.coach.startersRoleplay);

    for (const entry of entries) {
      expect(entry.language).toBe("en");
      if (entry.context === "general") {
        expect(entry.mode).toBe("ask");
        expect(generalStarters).toContain(entry.question);
      } else if (entry.mode === "ask") {
        expect(auditedStarters).toContain(entry.question);
      } else {
        expect(roleplayStarters).toContain(entry.question);
      }
    }

    const tmpDir = fs.mkdtempSync(path.join(process.cwd(), ".tmp-coach-"));
    try {
      const badFile = path.join(tmpDir, "bad.json");
      fs.writeFileSync(badFile, "{not valid json", "utf-8");
      expect(loadSavedCoach(badFile)).toEqual([]);
      expect(loadSavedCoach(path.join(tmpDir, "missing.json"))).toEqual([]);

      const mixedFile = path.join(tmpDir, "mixed.json");
      fs.writeFileSync(
        mixedFile,
        JSON.stringify([
          { context: "bad", mode: "ask", language: "en", question: "q", answer: "a" },
          { context: "general", mode: "ask", language: "en", question: "", answer: "a" },
          entries[0],
        ]),
        "utf-8",
      );
      expect(loadSavedCoach(mixedFile)).toEqual([entries[0]]);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("GET /health and /api/samples", () => {
  it("returns health status and fixed model id", async () => {
    const { baseUrl } = await startTestApp();
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "ok",
      model: "gemini-4-hydrogen",
      backup_model: "gemini-helium",
      fake: true,
    });
    expect(res.headers.get("content-security-policy")).toBeNull();
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("permissions-policy")).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
  });

  it("applies CSP only in production, without frame-ancestors, allowing font data:", async () => {
    const { baseUrl } = await startTestApp({
      config: { fakeGemini: true, isProduction: true },
    });
    const res = await fetch(`${baseUrl}/api/samples`);
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy");
    expect(csp).toBe(PRODUCTION_CSP);
    expect(csp).not.toContain("frame-ancestors");
    expect(csp).toContain("font-src 'self' data:");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("returns all three built-in samples", async () => {
    const { baseUrl } = await startTestApp();
    const res = await fetch(`${baseUrl}/api/samples`);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual(SAMPLES);
  });
});

describe("POST /api/audit", () => {
  it("audits all three built-in samples via fake Gemini", async () => {
    const { baseUrl } = await startTestApp();

    const expectations: Array<[keyof typeof SAMPLES, Verdict]> = [
      ["fair", Verdict.FAIR],
      ["check", Verdict.CHECK_THIS],
      ["red_flag", Verdict.RED_FLAG],
    ];

    for (const [key, expectedVerdict] of expectations) {
      const form = new FormData();
      form.append("text", SAMPLES[key]);
      const res = await fetch(`${baseUrl}/api/audit`, {
        method: "POST",
        body: form,
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.verdict).toBe(expectedVerdict);
    }
  });

  it("masks sensitive identifiers before calling gemini.extract", async () => {
    const extract = vi.fn().mockResolvedValue(SAMPLE_TERMS.fair);
    const mockGemini: GeminiService = {
      extract,
      explain: vi.fn(),
      coach: vi.fn(),
    };
    const { baseUrl } = await startTestApp({ gemini: mockGemini });

    const form = new FormData();
    form.append("text", SAMPLES.fair);
    const res = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(200);

    const passedText = extract.mock.calls[0][0].text as string;
    expect(passedText).toContain("[PAN]");
    expect(passedText).toContain("[ACCOUNT]");
    expect(passedText).toContain("[EMAIL]");
    expect(passedText).not.toContain("ABCDE1234F");
    expect(passedText).not.toContain("123456789012");

    const body = await res.json();
    // 3 from input text + 1 email inside lender grievance_contact returned by extract
    expect(body.masked_items).toBe(4);
    expect(body.verdict).toBe(Verdict.FAIR);
  });

  it("returns 422 when empty, 415 for non-image or spoofed magic bytes, and 413 for oversize", async () => {
    const { baseUrl } = await startTestApp();

    // 422 empty
    const emptyForm = new FormData();
    const emptyRes = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: emptyForm,
    });
    expect(emptyRes.status).toBe(422);

    // 415 non-image MIME
    const textFileForm = new FormData();
    textFileForm.append(
      "image",
      new Blob(["not an image"], { type: "text/plain" }),
      "fake.txt",
    );
    const mimeRes = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: textFileForm,
    });
    expect(mimeRes.status).toBe(415);

    // 415 spoofed PNG header
    const spoofForm = new FormData();
    spoofForm.append(
      "image",
      new Blob(["not actually png bytes"], { type: "image/png" }),
      "spoof.png",
    );
    const spoofRes = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: spoofForm,
    });
    expect(spoofRes.status).toBe(415);
    expect((await spoofRes.json()).detail).toBe("That file isn't a valid image.");

    // 413 oversize text
    const bigTextForm = new FormData();
    bigTextForm.append("text", "a".repeat(15_001));
    const bigTextRes = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: bigTextForm,
    });
    expect(bigTextRes.status).toBe(413);

    // 413 oversize image
    const bigImgForm = new FormData();
    bigImgForm.append(
      "image",
      new Blob([new Uint8Array(4 * 1024 * 1024 + 1)], { type: "image/png" }),
      "huge.png",
    );
    const bigImgRes = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: bigImgForm,
    });
    expect(bigImgRes.status).toBe(413);
  });

  it("uses saved sample terms with saved: true, and always calls Gemini live for photos or custom text", async () => {
    const extract = vi.fn().mockResolvedValue(SAMPLE_TERMS.red_flag);
    const mockGemini: GeminiService = {
      extract,
      explain: vi.fn(),
      coach: vi.fn(),
    };
    const saved: SavedSamplesStore = {
      fair: {
        terms: { ...SAMPLE_TERMS.fair, lender_name: "Saved Nilgiri Bank" },
      },
    };

    const { baseUrl } = await startTestApp({
      gemini: mockGemini,
      getSavedSamples: () => saved,
    });

    // Built-in sample uses saved terms & sets saved: true
    const sampleForm = new FormData();
    sampleForm.append("sample", "fair");
    sampleForm.append("text", SAMPLES.fair);
    const sampleRes = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: sampleForm,
    });
    expect(sampleRes.status).toBe(200);
    const sampleBody = await sampleRes.json();
    expect(sampleBody.saved).toBe(true);
    expect(sampleBody.verdict).toBe(Verdict.FAIR);
    expect(sampleBody.terms.lender_name).toBe("Saved Nilgiri Bank");
    expect(extract).not.toHaveBeenCalled();

    // Photo upload ALWAYS calls Gemini live even if sample key is attached
    const photoForm = new FormData();
    photoForm.append("sample", "fair");
    photoForm.append(
      "image",
      new Blob([VALID_PNG], { type: "image/png" }),
      "offer.png",
    );
    const photoRes = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: photoForm,
    });
    expect(photoRes.status).toBe(200);
    const photoBody = await photoRes.json();
    expect(photoBody.saved).toBeUndefined();
    expect(photoBody.verdict).toBe(Verdict.RED_FLAG);
    expect(extract).toHaveBeenCalledTimes(1);

    // Edited/pasted text ALWAYS calls Gemini live even if sample key is attached
    const customForm = new FormData();
    customForm.append("sample", "fair");
    customForm.append("text", "Custom pasted loan offer Rs 50,000");
    const customRes = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: customForm,
    });
    expect(customRes.status).toBe(200);
    const customBody = await customRes.json();
    expect(customBody.saved).toBeUndefined();
    expect(extract).toHaveBeenCalledTimes(2);
  });

  it("propagates Gemini timeout error with its own message (no daily-limit claim)", async () => {
    const mockGemini: GeminiService = {
      extract: vi
        .fn()
        .mockRejectedValue(
          new GeminiError("ai_timeout", AI_TIMEOUT_MESSAGE, 504),
        ),
      explain: vi.fn(),
      coach: vi.fn(),
    };
    const { baseUrl } = await startTestApp({ gemini: mockGemini });

    const form = new FormData();
    form.append("text", "Loan Rs 50,000");
    const res = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(504);
    const body = await res.json();
    expect(body.error).toBe("ai_timeout");
    expect(body.detail).toBe(AI_TIMEOUT_MESSAGE);
    expect(body.detail.toLowerCase()).not.toContain("limit");
  });

  it("propagates Gemini 503 high-demand error with its own clear busy message", async () => {
    const mockGemini: GeminiService = {
      extract: vi
        .fn()
        .mockRejectedValue(new GeminiError("ai_busy", AI_BUSY_MESSAGE, 503)),
      explain: vi.fn(),
      coach: vi.fn(),
    };
    const { baseUrl } = await startTestApp({ gemini: mockGemini });

    const form = new FormData();
    form.append("text", "Loan Rs 50,000");
    const res = await fetch(`${baseUrl}/api/audit`, {
      method: "POST",
      body: form,
    });
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error).toBe("ai_busy");
    expect(body.detail).toBe(AI_BUSY_MESSAGE);
  });
});

describe("POST /api/explain", () => {
  it("re-runs audit rules instead of trusting a forged client verdict", async () => {
    const explain = vi.fn().mockResolvedValue({
      summary: "Explained",
      looks_fair: [],
      worth_checking: ["Check APR"],
      questions_for_lender: ["Q1?", "Q2?", "Q3?"],
    });
    const mockGemini: GeminiService = {
      extract: vi.fn(),
      explain,
      coach: vi.fn(),
    };
    const { baseUrl } = await startTestApp({ gemini: mockGemini });

    const forgedAudit = {
      ...audit(SAMPLE_TERMS.red_flag),
      verdict: Verdict.FAIR,
      findings: [],
    };

    const res = await fetch(`${baseUrl}/api/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ audit: forgedAudit, language: "en" }),
    });
    expect(res.status).toBe(200);
    expect(explain).toHaveBeenCalledTimes(1);
    const auditedArg = explain.mock.calls[0][0];
    expect(auditedArg.verdict).toBe(Verdict.RED_FLAG);
    expect(auditedArg.findings.some((f: { code: string }) => f.code === "APR_UNDERSTATED")).toBe(true);
  });

  it("uses saved English explanation with saved: true, and calls Gemini for non-English", async () => {
    const explain = vi.fn().mockResolvedValue({
      summary: "Live Hindi summary",
      looks_fair: [],
      worth_checking: [],
      questions_for_lender: ["Q1?", "Q2?", "Q3?"],
    });
    const mockGemini: GeminiService = {
      extract: vi.fn(),
      explain,
      coach: vi.fn(),
    };
    const saved: SavedSamplesStore = {
      fair: {
        explanation_en: {
          summary: "Saved English summary",
          looks_fair: ["Clear fees"],
          worth_checking: [],
          questions_for_lender: ["Q1?", "Q2?", "Q3?"],
        },
      },
    };
    const { baseUrl } = await startTestApp({
      gemini: mockGemini,
      getSavedSamples: () => saved,
    });

    const enRes = await fetch(`${baseUrl}/api/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sample: "fair",
        audit: audit(SAMPLE_TERMS.fair),
        language: "en",
      }),
    });
    expect(enRes.status).toBe(200);
    const enBody = await enRes.json();
    expect(enBody.saved).toBe(true);
    expect(enBody.summary).toBe("Saved English summary");
    expect(explain).not.toHaveBeenCalled();

    const hiRes = await fetch(`${baseUrl}/api/explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sample: "fair",
        audit: audit(SAMPLE_TERMS.fair),
        language: "hi",
      }),
    });
    expect(hiRes.status).toBe(200);
    const hiBody = await hiRes.json();
    expect(hiBody.saved).toBeUndefined();
    expect(hiBody.summary).toBe("Live Hindi summary");
    expect(explain).toHaveBeenCalledTimes(1);
  });

  it("returns saved: true English explanations from saved-samples.json for fair and check without calling Gemini", async () => {
    const explain = vi.fn();
    const mockGemini: GeminiService = {
      extract: vi.fn(),
      explain,
      coach: vi.fn(),
    };
    const { baseUrl } = await startTestApp({ gemini: mockGemini });

    for (const key of ["fair", "check"] as const) {
      const res = await fetch(`${baseUrl}/api/explain`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sample: key,
          audit: audit(SAMPLE_TERMS[key]),
          language: "en",
        }),
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.saved).toBe(true);
      expect(typeof body.summary).toBe("string");
      expect(body.questions_for_lender).toHaveLength(3);
    }

    expect(explain).not.toHaveBeenCalled();
  });
});

describe("POST /api/coach", () => {
  it("streams SSE deltas in ask mode without an audit", async () => {
    const { baseUrl } = await startTestApp();
    const res = await fetch(`${baseUrl}/api/coach`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", text: "What is APR?" }],
        audit: null,
        mode: "ask",
        language: "en",
      }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const text = await res.text();
    const combined = text
      .split("\n")
      .filter((line) => line.startsWith("data: ") && line !== "data: {}")
      .map((line) => JSON.parse(line.slice(6)).delta as string)
      .join("");
    expect(combined.toLowerCase()).toContain("own loan document");
    expect(text).toContain("event: done\ndata: {}");
  });

  it("streams SSE deltas in roleplay mode ending with translated Coach tip line on its own line", async () => {
    const { baseUrl } = await startTestApp();
    const cases: Array<{ language: "en" | "hi" | "te"; prefix: string }> = [
      { language: "en", prefix: "Coach tip:" },
      { language: "hi", prefix: "कोच की सलाह:" },
      { language: "te", prefix: "కోచ్ సలహా:" },
    ];

    for (const { language, prefix } of cases) {
      const res = await fetch(`${baseUrl}/api/coach`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", text: "Explain all fees." }],
          audit: audit(SAMPLE_TERMS.fair),
          mode: "roleplay",
          language,
        }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/event-stream");
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(res.headers.get("x-accel-buffering")).toBe("no");

      const text = await res.text();
      const combined = text
        .split("\n")
        .filter((line) => line.startsWith("data: ") && line !== "data: {}")
        .map((line) => JSON.parse(line.slice(6)).delta as string)
        .join("");
      const lines = combined.trim().split("\n");
      expect(lines[lines.length - 1].startsWith(prefix)).toBe(true);
      expect(text).toContain("event: done\ndata: {}");
    }
  });

  it("requires an audit for roleplay mode", async () => {
    const coach = vi.fn();
    const mockGemini: GeminiService = {
      extract: vi.fn(),
      explain: vi.fn(),
      coach,
    };
    const { baseUrl } = await startTestApp({ gemini: mockGemini });

    const res = await fetch(`${baseUrl}/api/coach`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", text: "Explain fees" }],
        audit: null,
        mode: "roleplay",
        language: "en",
      }),
    });

    expect(res.status).toBe(422);
    expect(coach).not.toHaveBeenCalled();
  });

  it("masks every chat message, sends only the last 10, and validates inputs", async () => {
    const coach = vi.fn().mockImplementation(async function* () {
      yield "Okay";
    });
    const mockGemini: GeminiService = {
      extract: vi.fn(),
      explain: vi.fn(),
      coach,
    };
    const { baseUrl } = await startTestApp({ gemini: mockGemini });

    const invalidRes = await fetch(`${baseUrl}/api/coach`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "assistant", text: "Hi" }],
        audit: null,
      }),
    });
    expect(invalidRes.status).toBe(422);

    const messages = Array.from({ length: 14 }, (_, idx) => ({
      role: idx % 2 === 0 ? ("assistant" as const) : ("user" as const),
      text: `Msg ${idx + 1} phone 9876543210 PAN ABCDE1234F`,
    }));
    const res = await fetch(`${baseUrl}/api/coach`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages,
        audit: null,
        mode: "ask",
        language: "en",
      }),
    });
    await res.text();
    expect(coach).toHaveBeenCalledTimes(1);
    const sent = coach.mock.calls[0][0] as Array<{ role: string; text: string }>;
    expect(sent).toHaveLength(9);
    expect(sent[0].role).toBe("user");
    expect(sent[0].text).toContain("Msg 6 ");
    expect(sent[8].text).toContain("Msg 14 ");
    for (const msg of sent) {
      expect(msg.text).toContain("[PHONE]");
      expect(msg.text).toContain("[PAN]");
      expect(msg.text).not.toContain("9876543210");
      expect(msg.text).not.toContain("ABCDE1234F");
    }
  });

  it("emits SSE error events for busy (503), rate limit (429), and timeout (504)", async () => {
    const cases = [
      { code: "ai_busy", status: 503, detail: AI_BUSY_MESSAGE },
      {
        code: "ai_rate_limited",
        status: 429,
        detail: AI_RATE_LIMITED_MESSAGE,
      },
      {
        code: "ai_timeout",
        status: 504,
        detail: AI_TIMEOUT_MESSAGE,
      },
    ] as const;

    for (const item of cases) {
      const mockGemini: GeminiService = {
        extract: vi.fn(),
        explain: vi.fn(),
        async *coach() {
          throw new GeminiError(item.code, item.detail, item.status);
        },
      };
      const { baseUrl } = await startTestApp({ gemini: mockGemini });

      const res = await fetch(`${baseUrl}/api/coach`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", text: "Hello" }],
          audit: null,
        }),
      });
      const text = await res.text();
      expect(text).toContain("event: error");
      expect(text).toContain(item.code);
      expect(text).toContain(item.detail);
    }
  });

  it("aborts Gemini stream when client closes connection early", async () => {
    let aborted = false;
    let streamStartedResolve: (() => void) | undefined;
    const streamStarted = new Promise<void>((resolve) => {
      streamStartedResolve = resolve;
    });
    let abortResolve: (() => void) | undefined;
    const abortHappened = new Promise<void>((resolve) => {
      abortResolve = resolve;
    });

    const mockGemini: GeminiService = {
      extract: vi.fn(),
      explain: vi.fn(),
      async *coach(_messages, _audit, _mode, _language, options) {
        options?.signal?.addEventListener("abort", () => {
          aborted = true;
          abortResolve?.();
        });
        yield "First ";
        streamStartedResolve?.();
        await new Promise(() => {
          // wait forever until aborted
        });
      },
    };

    const { baseUrl } = await startTestApp({ gemini: mockGemini });
    const controller = new AbortController();
    const res = await fetch(`${baseUrl}/api/coach`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", text: "Hello" }],
        audit: null,
      }),
      signal: controller.signal,
    });

    const reader = res.body!.getReader();
    await reader.read();
    await streamStarted;
    controller.abort();
    await reader.cancel().catch(() => {});

    await Promise.race([
      abortHappened,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("abort did not fire")), 1000),
      ),
    ]);
    expect(aborted).toBe(true);
  });

  it("serves saved general and red_flag ask/roleplay answers without calling Gemini, and falls back to live Gemini otherwise", async () => {
    const coach = vi.fn().mockImplementation(async function* () {
      yield "Live answer";
    });
    const mockGemini: GeminiService = {
      extract: vi.fn(),
      explain: vi.fn(),
      coach,
    };
    const { baseUrl } = await startTestApp({ gemini: mockGemini });
    const entries: SavedCoachEntry[] = loadSavedCoach();
    const generalEntry = entries.find((e) => e.context === "general")!;
    const redFlagAsk = entries.find(
      (e) => e.context === "red_flag" && e.mode === "ask",
    )!;
    const redFlagRoleplay = entries.find(
      (e) => e.context === "red_flag" && e.mode === "roleplay",
    )!;

    const parseSse = (raw: string) =>
      raw
        .split("\n\n")
        .filter((f) => f.includes("data: ") && !f.includes("event: done"))
        .map((f) => JSON.parse(f.replace(/^data: /, "")) as { delta: string; saved?: boolean });

    // 1. Saved general answer served without calling Gemini
    const generalRes = await fetch(`${baseUrl}/api/coach`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "user", text: `  ${generalEntry.question}  ` }],
        audit: null,
        mode: "ask",
        language: "en",
      }),
    });
    expect(generalRes.status).toBe(200);
    const generalRaw = await generalRes.text();
    const generalFrames = parseSse(generalRaw);
    expect(generalFrames).toEqual([{ delta: generalEntry.answer, saved: true }]);
    expect(generalRaw).toContain("event: done\ndata: {}");
    expect(coach).not.toHaveBeenCalled();

    // 2. Saved red_flag ask and roleplay answers served when sample and audit match
    const redFlagAudit = audit(SAMPLE_TERMS.red_flag);
    for (const entry of [redFlagAsk, redFlagRoleplay]) {
      const res = await fetch(`${baseUrl}/api/coach`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "user", text: entry.question }],
          audit: redFlagAudit,
          sample: "red_flag",
          mode: entry.mode,
          language: "en",
        }),
      });
      expect(res.status).toBe(200);
      const frames = parseSse(await res.text());
      expect(frames).toEqual([{ delta: entry.answer, saved: true }]);
    }
    expect(coach).not.toHaveBeenCalled();

    // 3. NOT served (live Gemini called without saved: true) when numbers differ, sample missing, >1 message, text differs, or hi/te
    const liveCases = [
      // Audit numbers differ
      {
        messages: [{ role: "user", text: redFlagAsk.question }],
        audit: audit({ ...SAMPLE_TERMS.red_flag, principal: 60000 }),
        sample: "red_flag",
        mode: "ask",
        language: "en",
      },
      // Sample missing
      {
        messages: [{ role: "user", text: redFlagAsk.question }],
        audit: redFlagAudit,
        mode: "ask",
        language: "en",
      },
      // More than one message (follow-up)
      {
        messages: [
          { role: "user", text: "Hello" },
          { role: "assistant", text: "Hi" },
          { role: "user", text: redFlagAsk.question },
        ],
        audit: redFlagAudit,
        sample: "red_flag",
        mode: "ask",
        language: "en",
      },
      // Question text differs
      {
        messages: [{ role: "user", text: `${generalEntry.question}?` }],
        audit: null,
        mode: "ask",
        language: "en",
      },
      // Language is hi or te
      {
        messages: [{ role: "user", text: generalEntry.question }],
        audit: null,
        mode: "ask",
        language: "hi",
      },
      {
        messages: [{ role: "user", text: redFlagAsk.question }],
        audit: redFlagAudit,
        sample: "red_flag",
        mode: "ask",
        language: "te",
      },
    ];

    for (const payload of liveCases) {
      const res = await fetch(`${baseUrl}/api/coach`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      expect(res.status).toBe(200);
      const raw = await res.text();
      const frames = parseSse(raw);
      expect(frames).toEqual([{ delta: "Live answer" }]);
      expect(raw).not.toContain('"saved"');
    }
    expect(coach).toHaveBeenCalledTimes(liveCases.length);
  });
});

describe("Rate limiting", () => {
  it("returns 429 on /api/* after exceeding limit", async () => {
    const limiter = createRateLimiter(2);
    const { baseUrl } = await startTestApp({ rateLimiter: limiter });

    expect((await fetch(`${baseUrl}/api/samples`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/samples`)).status).toBe(200);
    const limited = await fetch(`${baseUrl}/api/samples`);
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({
      error: "rate_limited",
      detail: "Too many requests. Try again in a minute.",
    });

    // /health is not under /api and remains reachable
    expect((await fetch(`${baseUrl}/health`)).status).toBe(200);
  });
});
