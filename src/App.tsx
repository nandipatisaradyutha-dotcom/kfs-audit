/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from "react";
import { AuditInputCard } from "./components/AuditInputCard.tsx";
import { BargainCard } from "./components/BargainCard.tsx";
import { CoachCard } from "./components/CoachCard.tsx";
import { ExplanationCard } from "./components/ExplanationCard.tsx";
import { FindingsList } from "./components/FindingsList.tsx";
import { HeaderBar } from "./components/HeaderBar.tsx";
import { KeyNumbersGrid } from "./components/KeyNumbersGrid.tsx";
import { LoanLens } from "./components/LoanLens.tsx";
import { TrueCostReveal } from "./components/TrueCostReveal.tsx";
import { VerdictCard } from "./components/VerdictCard.tsx";
import { SAMPLES } from "../server/samples.ts";
import { getMessages } from "./i18n/index.ts";
import { canShowBargainMode } from "./lib/bargain.ts";
import { isMatchingSampleText, mapApiErrorCode } from "./lib/format.ts";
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
    return mapApiErrorCode(
      typeof data?.error === "string" ? data.error : undefined,
      typeof data?.detail === "string" ? data.detail : undefined,
      messages.errors,
    );
  } catch {
    // Non-JSON error body
  }
  return messages.errors.generic;
}

export default function App() {
  const [isDark, setIsDark] = useState(false);
  const [language, setLanguage] = useState<Language>("en");
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [samples, setSamples] = useState<SamplesMap>(SAMPLES);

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
  const explainAbortRef = useRef<AbortController | null>(null);
  const explainRequestIdRef = useRef(0);

  const t = getMessages(language);

  const cancelPendingExplain = () => {
    explainRequestIdRef.current += 1;
    explainAbortRef.current?.abort();
    explainAbortRef.current = null;
    setIsExplaining(false);
  };

  useEffect(() => {
    return () => {
      explainAbortRef.current?.abort();
    };
  }, []);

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
      const sampleTexts = [
        ...Object.values(SAMPLES),
        ...Object.values(samples),
      ];
      setText((current) =>
        isMatchingSampleText(current, sampleTexts) ? "" : current,
      );
    }
  };

  const runAudit = async (override?: { sample: SampleKey; text: string }) => {
    if (isAuditing) return;
    const targetImage = override ? null : preparedImage;
    const targetSample = override ? override.sample : selectedSample;
    const targetText = override ? override.text : text;
    const trimmed = targetText.trim();

    if (!targetImage && trimmed.length === 0) {
      setAuditError(t.input.emptyError);
      return;
    }

    if (override) {
      if (preparedImage) {
        URL.revokeObjectURL(preparedImage.previewUrl);
        setPreparedImage(null);
      }
      setSelectedSample(override.sample);
      setText(override.text);
    }

    setIsAuditing(true);
    setAuditError(null);

    try {
      const formData = new FormData();
      if (targetImage) {
        formData.append("image", targetImage.blob, "document.jpg");
      }
      if (trimmed.length > 0) {
        formData.append("text", targetText);
      }
      if (!targetImage && targetSample) {
        formData.append("sample", targetSample);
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
      cancelPendingExplain();
      setAuditResult(data);
      setAuditedSampleKey(!targetImage ? targetSample : null);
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

  const handleAudit = async () => {
    await runAudit();
  };

  const handleCheckMyLoan = () => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const card = document.getElementById("kfs-upload-card");
    if (card) {
      card.scrollIntoView({
        behavior: prefersReduced ? "auto" : "smooth",
        block: "start",
      });
    }
    const photoButton =
      document.getElementById("kfs-choose-photo-btn") ??
      document.getElementById("kfs-replace-photo-btn");
    if (photoButton instanceof HTMLElement) {
      photoButton.focus({ preventScroll: true });
    }
  };

  const handleSeeOfferAudited = () => {
    const redFlagText = samples?.red_flag ?? SAMPLES.red_flag;
    void runAudit({ sample: "red_flag", text: redFlagText });
  };

  const handleTryBargain = () => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const card = document.getElementById("bargain-card");
    if (card) {
      card.scrollIntoView({
        behavior: prefersReduced ? "auto" : "smooth",
        block: "start",
      });
    }
    const heading = document.getElementById("bargain-heading");
    if (heading instanceof HTMLElement) {
      heading.focus({ preventScroll: true });
    }
  };

  const handleExplain = async () => {
    if (!auditResult || isExplaining) return;

    const requestId = ++explainRequestIdRef.current;
    explainAbortRef.current?.abort();
    const controller = new AbortController();
    explainAbortRef.current = controller;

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
        signal: controller.signal,
      });

      if (
        requestId !== explainRequestIdRef.current ||
        controller.signal.aborted
      ) {
        return;
      }

      if (!response.ok) {
        const message = await readApiError(response, t);
        if (
          requestId !== explainRequestIdRef.current ||
          controller.signal.aborted
        ) {
          return;
        }
        setExplainError(message);
        return;
      }

      const data = (await response.json()) as Explanation;
      if (
        requestId !== explainRequestIdRef.current ||
        controller.signal.aborted
      ) {
        return;
      }
      setExplanation(data);
      setExplanationLanguage(language);
    } catch (err) {
      if (
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError") ||
        controller.signal.aborted ||
        requestId !== explainRequestIdRef.current
      ) {
        return;
      }
      setExplainError(t.errors.network);
    } finally {
      if (requestId === explainRequestIdRef.current) {
        explainAbortRef.current = null;
        setIsExplaining(false);
      }
    }
  };

  const handleCheckAnother = () => {
    cancelPendingExplain();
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
      className="relative flex min-h-screen flex-col bg-[var(--bg)] text-[var(--ink)]"
    >
      <div aria-hidden="true" className="ambient-lighting" />

      <HeaderBar
        language={language}
        onLanguageChange={setLanguage}
        isDark={isDark}
        onToggleTheme={() => setIsDark((prev) => !prev)}
      />

      {health?.fake && (
        <div
          role="status"
          className="relative z-10 border-b border-[var(--border)] bg-[var(--marigold)] px-4 py-2 text-center text-[13px] font-bold leading-snug text-[#14110A] sm:text-sm"
        >
          {t.demoModeBanner}
        </div>
      )}

      <main className="relative z-10 mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 lg:py-8">
        {!auditResult && (
          <LoanLens
            language={language}
            isAuditing={isAuditing}
            onCheckMyLoan={handleCheckMyLoan}
            onSeeOfferAudited={handleSeeOfferAudited}
          />
        )}

        <div className="space-y-6 lg:space-y-8">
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
            <div key={resultRunId} className="space-y-6 lg:space-y-8">
              <VerdictCard
                language={language}
                audit={auditResult}
                cardRef={verdictCardRef}
                headingRef={verdictHeadingRef}
                onTryBargain={
                  canShowBargainMode(auditResult) ? handleTryBargain : undefined
                }
              />

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-8">
                <div className="lg:col-span-7 lg:col-start-1 lg:row-start-1">
                  <TrueCostReveal language={language} audit={auditResult} />
                </div>
                <div className="lg:col-span-12 lg:row-start-2">
                  <FindingsList
                    language={language}
                    findings={auditResult.findings}
                  />
                </div>
                <div className="lg:col-span-5 lg:col-start-8 lg:row-start-1">
                  <KeyNumbersGrid language={language} audit={auditResult} />
                </div>
              </div>

              <BargainCard language={language} audit={auditResult} />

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
            sample={auditedSampleKey}
            auditRunId={resultRunId}
          />
        </div>
      </main>

      <footer className="relative z-10 mt-8 border-t border-[var(--border)] bg-[var(--surface)] px-4 py-6 text-center text-[13px] leading-relaxed text-[var(--ink-muted)] sm:text-sm">
        <span className="break-words">{t.footer.disclaimer}</span>
      </footer>
    </div>
  );
}
