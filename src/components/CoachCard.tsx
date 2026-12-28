import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  Lightbulb,
  MessageCircle,
  RotateCcw,
  Send,
  ShieldCheck,
  Square,
  Trash2,
  UserRound,
} from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import { fillTemplate } from "../lib/format.ts";
import type { AuditResult, Language } from "../types.ts";

export type CoachMode = "ask" | "roleplay";

interface CoachTurn {
  id: number;
  role: "user" | "assistant";
  text: string;
  stopped?: boolean;
}

interface CoachCardProps {
  language: Language;
  audit: AuditResult | null;
  auditRunId: number;
}

const TIP_PREFIXES = ["coach tip:", "कोच की सलाह:", "కోచ్ సలహా:"];

function isCoachTipLine(line: string): boolean {
  const trimmed = line.trim().toLowerCase();
  return TIP_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

function getLocalizedError(
  code: string | undefined,
  serverDetail: string | undefined,
  coachStrings: ReturnType<typeof getMessages>["coach"],
): string {
  if (code === "ai_busy") return coachStrings.errorBusy;
  if (code === "ai_rate_limited") return coachStrings.errorRateLimit;
  if (code === "ai_timeout") return coachStrings.errorTimeout;
  if (typeof serverDetail === "string" && serverDetail.trim().length > 0) {
    return serverDetail;
  }
  return coachStrings.errorGeneric;
}

interface StreamErrorPayload {
  error?: string;
  detail?: string;
}

function parseSseFrame(rawFrame: string): {
  event: string;
  data: string;
} | null {
  const lines = rawFrame.split("\n");
  let event = "message";
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  if (dataLines.length === 0 && event === "message") {
    return null;
  }
  return { event, data: dataLines.join("\n") };
}

function renderReplyContent(
  text: string,
  mode: CoachMode,
): ReactNode {
  if (mode !== "roleplay") {
    return <p className="break-words whitespace-pre-wrap">{text}</p>;
  }

  const lines = text.split("\n");
  return (
    <div className="space-y-2">
      {lines.map((line, index) => {
        if (isCoachTipLine(line)) {
          return (
            <div
              key={index}
              className="flex items-start gap-2 rounded-xl border border-[var(--marigold)] bg-[var(--marigold-soft)] px-3 py-2 text-xs font-semibold leading-relaxed text-[var(--ink)] sm:text-sm"
            >
              <Lightbulb
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--marigold-ink)]"
              />
              <span className="min-w-0 break-words whitespace-pre-wrap">
                {line}
              </span>
            </div>
          );
        }
        if (line.length === 0) {
          return null;
        }
        return (
          <p key={index} className="break-words whitespace-pre-wrap">
            {line}
          </p>
        );
      })}
    </div>
  );
}

export function CoachCard({ language, audit, auditRunId }: CoachCardProps) {
  const t = getMessages(language);

  const [mode, setMode] = useState<CoachMode>("ask");
  const [histories, setHistories] = useState<Record<CoachMode, CoachTurn[]>>({
    ask: [],
    roleplay: [],
  });
  const [drafts, setDrafts] = useState<Record<CoachMode, string>>({
    ask: "",
    roleplay: "",
  });
  const [errors, setErrors] = useState<Record<CoachMode, string | null>>({
    ask: null,
    roleplay: null,
  });
  const [streamingMode, setStreamingMode] = useState<CoachMode | null>(null);
  const [awaitingFirstChunk, setAwaitingFirstChunk] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const nextIdRef = useRef(1);
  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const askTabRef = useRef<HTMLButtonElement | null>(null);
  const roleplayTabRef = useRef<HTMLButtonElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastAuditRunRef = useRef<number>(auditRunId);

  // Clean up any in-flight stream on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Reset roleplay conversation when a different loan is audited or cleared
  useEffect(() => {
    if (lastAuditRunRef.current === auditRunId) return;
    lastAuditRunRef.current = auditRunId;
    if (streamingMode === "roleplay") {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setStreamingMode(null);
      setAwaitingFirstChunk(false);
    }
    setHistories((prev) => ({ ...prev, roleplay: [] }));
    setErrors((prev) => ({ ...prev, roleplay: null }));
    setDrafts((prev) => ({ ...prev, roleplay: "" }));
  }, [auditRunId, streamingMode]);

  const activeMessages = histories[mode];
  const activeDraft = drafts[mode];
  const activeError = errors[mode];
  const isStreaming = streamingMode !== null;
  const isStreamingHere = streamingMode === mode;
  const roleplayLocked = mode === "roleplay" && audit === null;

  const starters =
    mode === "roleplay"
      ? [
          t.coach.startersRoleplay.s1,
          t.coach.startersRoleplay.s2,
          t.coach.startersRoleplay.s3,
          t.coach.startersRoleplay.s4,
        ]
      : audit !== null
        ? [
            t.coach.startersAudited.s1,
            t.coach.startersAudited.s2,
            t.coach.startersAudited.s3,
            t.coach.startersAudited.s4,
          ]
        : [
            t.coach.startersGeneral.s1,
            t.coach.startersGeneral.s2,
            t.coach.startersGeneral.s3,
            t.coach.startersGeneral.s4,
          ];

  const scrollChatBottom = () => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    messagesEndRef.current?.scrollIntoView({
      behavior: prefersReduced ? "auto" : "smooth",
      block: "nearest",
    });
  };

  const handleStop = () => {
    abortControllerRef.current?.abort();
  };

  const handleClear = () => {
    if (streamingMode === mode) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setStreamingMode(null);
      setAwaitingFirstChunk(false);
    }
    setHistories((prev) => ({ ...prev, [mode]: [] }));
    setErrors((prev) => ({ ...prev, [mode]: null }));
    textareaRef.current?.focus();
  };

  const sendMessage = async (rawText: string, targetMode: CoachMode) => {
    const trimmed = rawText.trim();
    if (trimmed.length === 0 || isStreaming) return;
    if (targetMode === "roleplay" && audit === null) return;

    const userTurnId = nextIdRef.current++;
    const assistantTurnId = nextIdRef.current++;

    const priorTurns = histories[targetMode];
    const requestMessages = [
      ...priorTurns.map((m) => ({ role: m.role, text: m.text })),
      { role: "user" as const, text: trimmed },
    ].slice(-20);

    setErrors((prev) => ({ ...prev, [targetMode]: null }));
    setDrafts((prev) => ({ ...prev, [targetMode]: "" }));
    setAnnouncement("");
    setHistories((prev) => ({
      ...prev,
      [targetMode]: [
        ...prev[targetMode],
        { id: userTurnId, role: "user", text: trimmed },
        { id: assistantTurnId, role: "assistant", text: "" },
      ],
    }));

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setStreamingMode(targetMode);
    setAwaitingFirstChunk(true);

    let receivedAnyDelta = false;
    let streamError: string | null = null;
    let completedNormally = false;

    const appendDelta = (delta: string) => {
      if (!delta) return;
      if (!receivedAnyDelta) {
        receivedAnyDelta = true;
        setAwaitingFirstChunk(false);
      }
      setHistories((prev) => ({
        ...prev,
        [targetMode]: prev[targetMode].map((item) =>
          item.id === assistantTurnId
            ? { ...item, text: item.text + delta }
            : item,
        ),
      }));
    };

    try {
      const response = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: requestMessages,
          audit,
          mode: targetMode,
          language,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let payload: StreamErrorPayload = {};
        try {
          payload = (await response.json()) as StreamErrorPayload;
        } catch {
          // Non-JSON error body
        }
        streamError = getLocalizedError(payload.error, payload.detail, t.coach);
        return;
      }

      if (!response.body) {
        streamError = t.coach.errorGeneric;
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, "\n");

        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
          const rawFrame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const frame = parseSseFrame(rawFrame);

          if (frame) {
            if (frame.event === "done") {
              completedNormally = true;
            } else if (frame.event === "error") {
              let errPayload: StreamErrorPayload = {};
              try {
                errPayload = JSON.parse(frame.data) as StreamErrorPayload;
              } catch {
                // Ignore malformed payload
              }
              streamError = getLocalizedError(
                errPayload.error,
                errPayload.detail,
                t.coach,
              );
            } else if (frame.data) {
              try {
                const parsed = JSON.parse(frame.data) as { delta?: unknown };
                if (typeof parsed.delta === "string") {
                  appendDelta(parsed.delta);
                }
              } catch {
                // Ignore malformed delta frame
              }
            }
          }

          boundary = buffer.indexOf("\n\n");
        }
      }

      // Handle any trailing frame without final blank line
      if (buffer.trim().length > 0) {
        const frame = parseSseFrame(buffer.replace(/\r\n/g, "\n"));
        if (frame) {
          if (frame.event === "done") {
            completedNormally = true;
          } else if (frame.event === "error") {
            let errPayload: StreamErrorPayload = {};
            try {
              errPayload = JSON.parse(frame.data) as StreamErrorPayload;
            } catch {
              // Ignore malformed payload
            }
            streamError = getLocalizedError(
              errPayload.error,
              errPayload.detail,
              t.coach,
            );
          } else if (frame.data) {
            try {
              const parsed = JSON.parse(frame.data) as { delta?: unknown };
              if (typeof parsed.delta === "string") {
                appendDelta(parsed.delta);
              }
            } catch {
              // Ignore malformed delta frame
            }
          }
        }
      }

      if (!streamError && receivedAnyDelta) {
        completedNormally = true;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        // User stopped streaming; keep any partial text
        if (receivedAnyDelta) {
          setHistories((prev) => ({
            ...prev,
            [targetMode]: prev[targetMode].map((item) =>
              item.id === assistantTurnId ? { ...item, stopped: true } : item,
            ),
          }));
        } else {
          setHistories((prev) => ({
            ...prev,
            [targetMode]: prev[targetMode].filter(
              (item) => item.id !== assistantTurnId,
            ),
          }));
          setDrafts((prev) => ({ ...prev, [targetMode]: trimmed }));
        }
        return;
      }
      streamError = t.coach.errorGeneric;
    } finally {
      abortControllerRef.current = null;
      setStreamingMode(null);
      setAwaitingFirstChunk(false);

      if (streamError) {
        setErrors((prev) => ({ ...prev, [targetMode]: streamError }));
        setDrafts((prev) => ({ ...prev, [targetMode]: trimmed }));
        setHistories((prev) => ({
          ...prev,
          [targetMode]: prev[targetMode].filter((item) => {
            if (item.id === assistantTurnId && !receivedAnyDelta) return false;
            if (item.id === userTurnId && !receivedAnyDelta) return false;
            return true;
          }),
        }));
      } else if (completedNormally) {
        setAnnouncement(t.coach.replyFinished);
        scrollChatBottom();
      }
    }
  };

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    current: CoachMode,
  ) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      const next: CoachMode = current === "ask" ? "roleplay" : "ask";
      setMode(next);
      (next === "ask" ? askTabRef : roleplayTabRef).current?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      setMode("ask");
      askTabRef.current?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      setMode("roleplay");
      roleplayTabRef.current?.focus();
    }
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void sendMessage(activeDraft, mode);
    }
  };

  const lenderDisplay =
    audit?.terms.lender_name?.trim() || t.verdict.unknownLender;

  return (
    <section
      aria-labelledby="coach-heading"
      className="sheet-surface rounded-2xl border border-[var(--border)] p-4 sm:p-6"
    >
      {/* Screen-reader live announcement when a streamed reply finishes */}
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--primary-soft)] text-[var(--primary-link)]">
              <MessageCircle aria-hidden="true" className="h-4 w-4" />
            </span>
            <h2
              id="coach-heading"
              className="break-words text-lg font-bold text-[var(--ink)]"
            >
              {t.coach.heading}
            </h2>
          </div>
          <p className="mt-1 break-words text-sm leading-relaxed text-[var(--ink-muted)]">
            {t.coach.subheading}
          </p>
        </div>

        {activeMessages.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-semibold leading-snug text-[var(--ink)] transition-colors hover:bg-[var(--primary-soft)]"
          >
            <Trash2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span>{t.coach.clear}</span>
          </button>
        )}
      </div>

      {/* Mode tabs */}
      <div
        role="tablist"
        aria-label={t.coach.heading}
        className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--surface-subtle)] p-1"
      >
        <button
          ref={askTabRef}
          id="coach-tab-ask"
          role="tab"
          type="button"
          aria-selected={mode === "ask"}
          aria-controls="coach-panel-ask"
          tabIndex={mode === "ask" ? 0 : -1}
          onClick={() => setMode("ask")}
          onKeyDown={(e) => handleTabKeyDown(e, "ask")}
          className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-2.5 py-2 text-center text-xs font-bold leading-snug transition-colors sm:text-sm ${
            mode === "ask"
              ? "bg-[var(--primary)] text-white shadow-sm"
              : "text-[var(--ink)] hover:bg-[var(--primary-soft)]"
          }`}
        >
          <span className="break-words">{t.coach.tabAsk}</span>
        </button>

        <button
          ref={roleplayTabRef}
          id="coach-tab-roleplay"
          role="tab"
          type="button"
          aria-selected={mode === "roleplay"}
          aria-controls="coach-panel-roleplay"
          tabIndex={mode === "roleplay" ? 0 : -1}
          onClick={() => setMode("roleplay")}
          onKeyDown={(e) => handleTabKeyDown(e, "roleplay")}
          className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-2.5 py-2 text-center text-xs font-bold leading-snug transition-colors sm:text-sm ${
            mode === "roleplay"
              ? "bg-[var(--primary)] text-white shadow-sm"
              : "text-[var(--ink)] hover:bg-[var(--primary-soft)]"
          }`}
        >
          <span className="break-words">{t.coach.tabRoleplay}</span>
        </button>
      </div>

      {/* Active tab panel */}
      <div
        id={mode === "ask" ? "coach-panel-ask" : "coach-panel-roleplay"}
        role="tabpanel"
        aria-labelledby={
          mode === "ask" ? "coach-tab-ask" : "coach-tab-roleplay"
        }
        className="mt-4 space-y-4"
      >
        {/* Context strip */}
        {!roleplayLocked && (
          <div className="rounded-xl bg-[var(--primary-soft)] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--ink)] sm:text-sm">
            <p className="break-words font-semibold">
              {audit !== null
                ? fillTemplate(t.coach.usingAudit, { lender: lenderDisplay })
                : t.coach.generalModeNote}
            </p>
            <p className="mt-1 flex items-start gap-1.5 break-words text-xs text-[var(--ink-muted)]">
              <ShieldCheck
                aria-hidden="true"
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--primary-link)]"
              />
              <span>{t.coach.privacyNote}</span>
            </p>
          </div>
        )}

        {/* Roleplay locked state when no loan is audited yet */}
        {roleplayLocked ? (
          <div className="rounded-xl border border-[var(--marigold)] bg-[var(--marigold-soft)] p-4 text-sm leading-relaxed text-[var(--ink)]">
            <div className="flex items-start gap-2.5">
              <UserRound
                aria-hidden="true"
                className="mt-0.5 h-5 w-5 shrink-0 text-[var(--marigold-ink)]"
              />
              <p className="break-words font-medium">
                {t.coach.roleplayNeedsAudit}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMode("ask")}
              className="mt-3 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl bg-[var(--marigold)] px-4 py-2 text-sm font-bold leading-snug text-[#241B4B] transition-opacity hover:opacity-90"
            >
              {t.coach.tabAsk}
            </button>
          </div>
        ) : (
          <>
            {/* Conversation area */}
            <div className="space-y-3">
              {activeMessages.length === 0 && !activeError && (
                <div className="space-y-3">
                  <p className="break-words text-sm text-[var(--ink-muted)]">
                    {mode === "ask" ? t.coach.emptyAsk : t.coach.emptyRoleplay}
                  </p>
                  <div>
                    <p className="mb-2 break-words text-xs font-semibold text-[var(--ink-muted)]">
                      {t.coach.starterHint}
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {starters.map((question, idx) => (
                        <button
                          key={`${mode}-${audit !== null ? "audited" : "general"}-${idx}`}
                          type="button"
                          disabled={isStreaming}
                          onClick={() => void sendMessage(question, mode)}
                          className="min-h-11 cursor-pointer rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-left text-sm font-medium leading-snug text-[var(--ink)] transition-colors hover:border-[var(--primary)] hover:bg-[var(--primary-soft)] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <span className="break-words">{question}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeMessages.length > 0 && (
                <div
                  role="log"
                  aria-label={t.coach.heading}
                  aria-relevant="additions text"
                  className="max-h-96 space-y-3 overflow-y-auto pr-0.5"
                >
                  {activeMessages.map((turn, idx) => {
                    const isUser = turn.role === "user";
                    const isLastAssistant =
                      !isUser && idx === activeMessages.length - 1;
                    const showTyping =
                      isLastAssistant &&
                      isStreamingHere &&
                      awaitingFirstChunk &&
                      turn.text.length === 0;

                    return (
                      <div
                        key={turn.id}
                        className={`flex flex-col ${
                          isUser ? "items-end" : "items-start"
                        }`}
                      >
                        <span className="mb-1 px-1 text-xs font-semibold text-[var(--ink-muted)]">
                          {isUser
                            ? t.coach.you
                            : mode === "roleplay"
                              ? t.coach.lender
                              : t.coach.coach}
                        </span>
                        <div
                          className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed sm:max-w-[82%] ${
                            isUser
                              ? "rounded-tr-sm bg-[var(--primary)] text-white"
                              : "rounded-tl-sm border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--ink)]"
                          }`}
                        >
                          {showTyping ? (
                            <div
                              role="status"
                              className="flex items-center gap-2 text-[var(--ink-muted)]"
                            >
                              <span
                                aria-hidden="true"
                                className="inline-flex items-center gap-1"
                              >
                                <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--primary)] motion-reduce:animate-none" />
                                <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--primary)] [animation-delay:150ms] motion-reduce:animate-none" />
                                <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--primary)] [animation-delay:300ms] motion-reduce:animate-none" />
                              </span>
                              <span className="break-words text-xs font-medium">
                                {t.coach.typing}
                              </span>
                            </div>
                          ) : (
                            renderReplyContent(turn.text, mode)
                          )}

                          {turn.stopped && (
                            <p className="mt-2 break-words text-xs font-semibold text-[var(--ink-muted)]">
                              {t.coach.stoppedNote}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}

              {/* In-chat error banner (uses marigold to keep green/red strictly for loan outcomes) */}
              {activeError && (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-xl border border-[var(--marigold)] bg-[var(--marigold-soft)] p-3.5 text-sm text-[var(--ink)] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle
                      aria-hidden="true"
                      className="mt-0.5 h-5 w-5 shrink-0 text-[var(--marigold-ink)]"
                    />
                    <span className="break-words font-semibold leading-snug">
                      {activeError}
                    </span>
                  </div>
                  {activeDraft.trim().length > 0 && !isStreaming && (
                    <button
                      type="button"
                      onClick={() => void sendMessage(activeDraft, mode)}
                      className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--marigold)] px-3.5 py-2 text-xs font-bold leading-snug text-[#241B4B] transition-opacity hover:opacity-90"
                    >
                      <RotateCcw
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0"
                      />
                      <span>{t.errors.tryAgain}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Message composer */}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void sendMessage(activeDraft, mode);
              }}
              className="flex flex-col gap-2 border-t border-[var(--border)] pt-3 sm:flex-row sm:items-end"
            >
              <div className="min-w-0 flex-1">
                <label htmlFor={`coach-input-${mode}`} className="sr-only">
                  {t.coach.inputLabel}
                </label>
                <textarea
                  ref={textareaRef}
                  id={`coach-input-${mode}`}
                  rows={2}
                  maxLength={2000}
                  value={activeDraft}
                  onChange={(e) => {
                    const value = e.target.value;
                    setDrafts((prev) => ({ ...prev, [mode]: value }));
                  }}
                  onKeyDown={handleInputKeyDown}
                  placeholder={
                    mode === "ask"
                      ? t.coach.placeholderAsk
                      : t.coach.placeholderRoleplay
                  }
                  className="w-full resize-none rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2.5 text-sm leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)]"
                />
              </div>

              {isStreamingHere ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--marigold)] px-5 py-2.5 text-sm font-bold leading-snug text-[#241B4B] transition-opacity hover:opacity-90 sm:w-auto sm:shrink-0"
                >
                  <Square aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>{t.coach.stop}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isStreaming || activeDraft.trim().length === 0}
                  className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-5 py-2.5 text-sm font-bold leading-snug text-white transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-55 sm:w-auto sm:shrink-0"
                >
                  <Send aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>{t.coach.send}</span>
                </button>
              )}
            </form>
          </>
        )}
      </div>
    </section>
  );
}
