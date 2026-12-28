/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from "react";
import { AuditInputCard } from "./components/AuditInputCard.tsx";
import { CoachCard } from "./components/CoachCard.tsx";
import { ExplanationCard } from "./components/ExplanationCard.tsx";
import { FindingsList } from "./components/FindingsList.tsx";
import { HeaderBar } from "./components/HeaderBar.tsx";
import { KeyNumbersGrid } from "./components/KeyNumbersGrid.tsx";
import { TrueCostReveal } from "./components/TrueCostReveal.tsx";
import { VerdictCard } from "./components/VerdictCard.tsx";
import { getMessages } from "./i18n/index.ts";
import type { PreparedImage } from "./lib/imagePrep.ts";
import type {
  AuditResult,
  Explanation,
  HealthInfo,
  Language,
  SampleKey,
  SamplesMap,
} from "./types.ts";

async function readApiError(
  response: Response,
  messages: ReturnType<typeof getMessages>,
): Promise<string> {
  try {
    const data = (await response.json()) as {
      error?: unknown;
      detail?: unknown;
    };
    if (data?.error === "ai_timeout") return messages.errors.aiTimeout;
    if (data?.error === "ai_rate_limited") return messages.errors.aiRateLimit;
    if (data?.error === "ai_busy") return messages.errors.aiBusy;
    if (typeof data?.detail === "string" && data.detail.trim().length > 0) {
      return data.detail;
    }
  } catch {
    // Non-JSON error body
  }
  return messages.errors.generic;
}

export default function App() {
  const [isDark, setIsDark] = useState(false);
  const [language, setLanguage] = useState<Language>("en");
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [samples, setSamples] = useState<SamplesMap | null>(null);

  const [text, setText] = useState("");
  const [selectedSample, setSelectedSample] = useState<SampleKey | null>(null);
  const [preparedImage, setPreparedImage] = useState<PreparedImage | null>(
    null,
  );

  const [isAuditing, setIsAuditing] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditResult, setAuditResult] = useState<AuditResult | null>(null);
  const [auditedSampleKey, setAuditedSampleKey] = useState<SampleKey | null>(
    null,
  );
  const [resultRunId, setResultRunId] = useState(0);

  const [isExplaining, setIsExplaining] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);
  const [explanation, setExplanation] = useState<Explanation | null>(null);
  const [explanationLanguage, setExplanationLanguage] =
    useState<Language | null>(null);

  const verdictCardRef = useRef<HTMLElement | null>(null);
  const verdictHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const t = getMessages(language);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  // Keep <html lang> in sync for screen readers and script font shaping
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // Load server health and built-in samples — never calls Gemini
  useEffect(() => {
    const controller = new AbortController();

    fetch("/health", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: HealthInfo | null) => {
        if (data) setHealth(data);
      })
      .catch(() => {
        // Ignore transient startup check errors
      });

    fetch("/api/samples", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SamplesMap | null) => {
        if (data) setSamples(data);
      })
      .catch(() => {
        // Ignore if samples could not be fetched yet
      });

    return () => controller.abort();
  }, []);

  // Scroll the whole verdict card clear of the sticky header, then focus the heading
  useEffect(() => {
    if (!auditResult || resultRunId === 0) return;
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const card = verdictCardRef.current;
    const heading = verdictHeadingRef.current;
    if (card) {
      card.scrollIntoView({
        behavior: prefersReduced ? "auto" : "smooth",
        block: "start",
      });
    }
    if (heading) {
      heading.focus({ preventScroll: true });
    }
  }, [auditResult, resultRunId]);

  const handleTextChange = (nextText: string) => {
    setText(nextText);
    setAuditError(null);
    if (
      selectedSample &&
      samples &&
      nextText.trim() !== samples[selectedSample].trim()
    ) {
      setSelectedSample(null);
    }
  };

  const handleSelectSample = (key: SampleKey) => {
    if (!samples) return;
    if (preparedImage) {
      URL.revokeObjectURL(preparedImage.previewUrl);
      setPreparedImage(null);
    }
    setSelectedSample(key);
    setText(samples[key]);
    setAuditError(null);
  };

  const handleImagePrepared = (image: PreparedImage | null) => {
    setPreparedImage(image);
    setAuditError(null);
    if (image) {
      setSelectedSample(null);
    }
  };

  const handleAudit = async () => {
    if (isAuditing) return;
    const trimmed = text.trim();

    if (!preparedImage && trimmed.length === 0) {
      setAuditError(t.input.emptyError);
      return;
    }

    setIsAuditing(true);
    setAuditError(null);

    try {
      const formData = new FormData();
      if (preparedImage) {
        formData.append("image", preparedImage.blob, "document.jpg");
      }
      if (trimmed.length > 0) {
        formData.append("text", text);
      }
      if (!preparedImage && selectedSample) {
        formData.append("sample", selectedSample);
      }

      const response = await fetch("/api/audit", {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        setAuditError(await readApiError(response, t));
        return;
      }

      const data = (await response.json()) as AuditResult;
      setAuditResult(data);
      setAuditedSampleKey(!preparedImage ? selectedSample : null);
      setExplanation(null);
      setExplanationLanguage(null);
      setExplainError(null);
      setResultRunId((prev) => prev + 1);
    } catch {
      setAuditError(t.errors.network);
    } finally {
      setIsAuditing(false);
    }
  };

  const handleExplain = async () => {
    if (!auditResult || isExplaining) return;

    setIsExplaining(true);
    setExplainError(null);

    try {
      const response = await fetch("/api/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audit: auditResult,
          language,
          sample: auditedSampleKey ?? undefined,
        }),
      });

      if (!response.ok) {
        setExplainError(await readApiError(response, t));
        return;
      }

      const data = (await response.json()) as Explanation;
      setExplanation(data);
      setExplanationLanguage(language);
    } catch {
      setExplainError(t.errors.network);
    } finally {
      setIsExplaining(false);
    }
  };

  const handleCheckAnother = () => {
    setAuditResult(null);
    setAuditedSampleKey(null);
    setExplanation(null);
    setExplanationLanguage(null);
    setExplainError(null);
    setAuditError(null);
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({
      top: 0,
      behavior: prefersReduced ? "auto" : "smooth",
    });
  };

  return (
    <div
      id="top"
      className="flex min-h-screen flex-col bg-[var(--bg)] text-[var(--ink)]"
    >
      <HeaderBar
        language={language}
        onLanguageChange={setLanguage}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />

      {health?.fake && (
        <div
          role="status"
          className="border-b border-[var(--border)] bg-[var(--marigold)] px-4 py-2 text-center text-xs font-bold leading-snug text-[#241B4B] sm:text-sm"
        >
          {t.demoModeBanner}
        </div>
      )}

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {!auditResult && (
          <div className="mb-6 max-w-2xl">
            <h1 className="break-words text-3xl font-bold leading-tight tracking-tight text-balance text-[var(--ink)] sm:text-4xl">
              {t.intro.heading}
            </h1>
            <p className="mt-2.5 break-words text-base leading-relaxed text-[var(--ink-muted)]">
              {t.intro.subheading}
            </p>
          </div>
        )}

        <div className="space-y-6">
          <AuditInputCard
            language={language}
            text={text}
            onTextChange={handleTextChange}
            selectedSample={selectedSample}
            onSelectSample={handleSelectSample}
            samples={samples}
            preparedImage={preparedImage}
            onImagePrepared={handleImagePrepared}
            onSubmit={() => void handleAudit()}
            isAuditing={isAuditing}
            error={auditError}
            onRetry={() => void handleAudit()}
            isCollapsed={auditResult !== null}
            onCheckAnother={handleCheckAnother}
          />

          {auditResult && (
            <div key={resultRunId} className="space-y-6">
              <VerdictCard
                language={language}
                audit={auditResult}
                cardRef={verdictCardRef}
                headingRef={verdictHeadingRef}
              />

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
                <div className="space-y-6 lg:col-span-7">
                  <TrueCostReveal language={language} audit={auditResult} />
                  <FindingsList
                    language={language}
                    findings={auditResult.findings}
                  />
                </div>
                <div className="space-y-6 lg:col-span-5">
                  <KeyNumbersGrid language={language} audit={auditResult} />
                </div>
              </div>

              <ExplanationCard
                language={language}
                explanation={explanation}
                explanationLanguage={explanationLanguage}
                isLoading={isExplaining}
                error={explainError}
                onExplain={() => void handleExplain()}
              />
            </div>
          )}

          <CoachCard
            language={language}
            audit={auditResult}
            auditRunId={resultRunId}
          />
        </div>
      </main>

      <footer className="mt-8 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-5 text-center text-xs leading-relaxed text-[var(--ink-muted)] sm:text-sm">
        <span className="break-words">{t.footer.disclaimer}</span>
      </footer>
    </div>
  );
}
