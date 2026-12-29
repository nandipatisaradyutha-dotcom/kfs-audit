import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  ArrowUpRight,
  BookmarkCheck,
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
import {
  buildCoachRequestMessages,
  fillTemplate,
  mapApiErrorCode,
} from "../lib/format.ts";
import type { AuditResult, Language, SampleKey } from "../types.ts";

export type CoachMode = "ask" | "roleplay";

export type CoachAbortReason = "stop" | "clear" | "reset" | "unmount";

export interface CoachTurn {
  id: number;
  role: "user" | "assistant";
  text: string;
  stopped?: boolean;
  saved?: boolean;
}

export interface FailedTurnPair {
  userTurnId: number;
  assistantTurnId: number;
}

export function isActiveCoachRequest(
  activeController: AbortController | null,
  requestController: AbortController,
): boolean {
  return activeController === requestController;
}

export function resolveCoachAbort(options: {
  history: ReadonlyArray<CoachTurn>;
  userTurnId: number;
  assistantTurnId: number;
  receivedAnyDelta: boolean;
  reason: CoachAbortReason;
  submittedText: string;
}): {
  history: CoachTurn[];
  restoreDraft: string | null;
} {
  const {
    history,
    userTurnId,
    assistantTurnId,
    receivedAnyDelta,
    reason,
    submittedText,
  } = options;

  if (reason === "clear" || reason === "reset" || reason === "unmount") {
    return { history: [...history], restoreDraft: null };
  }

  if (receivedAnyDelta) {
    return {
      history: history.map((item) =>
        item.id === assistantTurnId ? { ...item, stopped: true } : item,
      ),
      restoreDraft: null,
    };
  }

  return {
    history: history.filter(
      (item) => item.id !== userTurnId && item.id !== assistantTurnId,
    ),
    restoreDraft: submittedText,
  };
}

export function prepareCoachTurnsForSend(options: {
  history: ReadonlyArray<CoachTurn>;
  failedPair: FailedTurnPair | null;
  replaceFailed: boolean;
  userTurnId: number;
  assistantTurnId: number;
  trimmedText: string;
}): {
  priorTurns: CoachTurn[];
  nextHistory: CoachTurn[];
} {
  const {
    history,
    failedPair,
    replaceFailed,
    userTurnId,
    assistantTurnId,
    trimmedText,
  } = options;

  const priorTurns =
    replaceFailed && failedPair
      ? history.filter(
          (item) =>
            item.id !== failedPair.userTurnId &&
            item.id !== failedPair.assistantTurnId,
        )
      : [...history];

  return {
    priorTurns,
    nextHistory: [
      ...priorTurns,
      { id: userTurnId, role: "user", text: trimmedText },
      { id: assistantTurnId, role: "assistant", text: "" },
    ],
  };
}

interface CoachCardProps {
  language: Language;
  audit: AuditResult | null;
  sample?: SampleKey | null;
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
  messages: ReturnType<typeof getMessages>,
): string {
  return mapApiErrorCode(code, serverDetail, {
    aiTimeout: messages.coach.errorTimeout,
    aiRateLimit: messages.coach.errorRateLimit,
    aiBusy: messages.coach.errorBusy,
    rateLimited: messages.errors.rateLimited,
    generic: messages.coach.errorGeneric,
  });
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
    const paragraphs = text.split(/\n{2,}/);
    if (paragraphs.length <= 1) {
      return <p className="break-words whitespace-pre-wrap">{text}</p>;
    }
    return (
      <div className="space-y-2.5">
        {paragraphs.map((paragraph, index) => (
          <p key={index} className="break-words whitespace-pre-wrap">
            {paragraph}
          </p>
        ))}
      </div>
    );
  }

  const lines = text.split("\n");
  return (
    <div className="space-y-2.5">
      {lines.map((line, index) => {
        if (isCoachTipLine(line)) {
          return (
            <div
              key={index}
              className="flex items-start gap-2 rounded-[12px] border border-[var(--marigold)]/50 bg-[var(--marigold-soft)] px-3 py-2 text-[13px] font-semibold leading-relaxed text-[var(--ink)] sm:text-sm"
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

export function CoachCard({
  language,
  audit,
  sample = null,
  auditRunId,
}: CoachCardProps) {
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
  const [showStillWorking, setShowStillWorking] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  const nextIdRef = useRef(1);
  const abortControllerRef = useRef<AbortController | null>(null);
  const abortReasonsRef = useRef<WeakMap<AbortController, CoachAbortReason>>(
    new WeakMap(),
  );
  const failedTurnsRef = useRef<Record<CoachMode, FailedTurnPair | null>>({
    ask: null,
    roleplay: null,
  });
  const streamingModeRef = useRef<CoachMode | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const askTabRef = useRef<HTMLButtonElement | null>(null);
  const roleplayTabRef = useRef<HTMLButtonElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastAuditRunRef = useRef<number>(auditRunId);

  streamingModeRef.current = streamingMode;

  const abortCurrentRequest = (reason: CoachAbortReason) => {
    const current = abortControllerRef.current;
    if (!current) return;
    abortReasonsRef.current.set(current, reason);
    current.abort();
  };

  // Clean up any in-flight stream on unmount
  useEffect(() => {
    return () => {
      abortCurrentRequest("unmount");
    };
  }, []);

  // Show a reassuring status line if the first reply chunk takes longer than 3 seconds
  useEffect(() => {
    if (streamingMode === null || !awaitingFirstChunk) {
      setShowStillWorking(false);
      return;
    }
    setShowStillWorking(false);
    const timer = window.setTimeout(() => {
      setShowStillWorking(true);
    }, 3000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [streamingMode, awaitingFirstChunk]);

  // Reset roleplay conversation when a different loan is audited or cleared
  useEffect(() => {
    if (lastAuditRunRef.current === auditRunId) return;
    lastAuditRunRef.current = auditRunId;
    if (streamingModeRef.current === "roleplay") {
      abortCurrentRequest("reset");
      abortControllerRef.current = null;
      streamingModeRef.current = null;
      setStreamingMode(null);
      setAwaitingFirstChunk(false);
    }
    failedTurnsRef.current.roleplay = null;
    setHistories((prev) => ({ ...prev, roleplay: [] }));
    setErrors((prev) => ({ ...prev, roleplay: null }));
    setDrafts((prev) => ({ ...prev, roleplay: "" }));
  }, [auditRunId]);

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
    abortCurrentRequest("stop");
  };

  const handleClear = () => {
    if (streamingModeRef.current === mode) {
      abortCurrentRequest("clear");
      abortControllerRef.current = null;
      streamingModeRef.current = null;
      setStreamingMode(null);
      setAwaitingFirstChunk(false);
    }
    failedTurnsRef.current[mode] = null;
    setHistories((prev) => ({ ...prev, [mode]: [] }));
    setErrors((prev) => ({ ...prev, [mode]: null }));
    textareaRef.current?.focus();
  };

  const sendMessage = async (
    rawText: string,
    targetMode: CoachMode,
    options?: { replaceFailed?: boolean },
  ) => {
    const trimmed = rawText.trim();
    if (trimmed.length === 0 || abortControllerRef.current !== null) return;
    if (targetMode === "roleplay" && audit === null) return;

    const userTurnId = nextIdRef.current++;
    const assistantTurnId = nextIdRef.current++;
    const replaceFailed = options?.replaceFailed === true;
    const failedPair = failedTurnsRef.current[targetMode];
    failedTurnsRef.current[targetMode] = null;

    const { priorTurns } = prepareCoachTurnsForSend({
      history: histories[targetMode],
      failedPair,
      replaceFailed,
      userTurnId,
      assistantTurnId,
      trimmedText: trimmed,
    });
    const requestMessages = buildCoachRequestMessages(priorTurns, trimmed);

    setErrors((prev) => ({ ...prev, [targetMode]: null }));
    setDrafts((prev) => ({ ...prev, [targetMode]: "" }));
    setAnnouncement("");
    setHistories((prev) => ({
      ...prev,
      [targetMode]: prepareCoachTurnsForSend({
        history: prev[targetMode],
        failedPair,
        replaceFailed,
        userTurnId,
        assistantTurnId,
        trimmedText: trimmed,
      }).nextHistory,
    }));

    const controller = new AbortController();
    abortControllerRef.current = controller;
    streamingModeRef.current = targetMode;
    setStreamingMode(targetMode);
    setAwaitingFirstChunk(true);

    let receivedAnyDelta = false;
    let streamError: string | null = null;
    let completedNormally = false;

    const appendDelta = (delta: string, isSaved = false) => {
      if (
        (!delta && !isSaved) ||
        !isActiveCoachRequest(abortControllerRef.current, controller) ||
        controller.signal.aborted
      ) {
        return;
      }
      if (delta && !receivedAnyDelta) {
        receivedAnyDelta = true;
        setAwaitingFirstChunk(false);
      }
      setHistories((prev) => ({
        ...prev,
        [targetMode]: prev[targetMode].map((item) =>
          item.id === assistantTurnId
            ? {
                ...item,
                text: item.text + delta,
                ...(isSaved ? { saved: true } : {}),
              }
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
          sample: audit ? (sample ?? undefined) : undefined,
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
        streamError = getLocalizedError(payload.error, payload.detail, t);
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
                t,
              );
            } else if (frame.data) {
              try {
                const parsed = JSON.parse(frame.data) as {
                  delta?: unknown;
                  saved?: unknown;
                };
                const isSavedFrame = parsed.saved === true;
                const deltaText =
                  typeof parsed.delta === "string" ? parsed.delta : "";
                if (deltaText || isSavedFrame) {
                  appendDelta(deltaText, isSavedFrame);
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
              t,
            );
          } else if (frame.data) {
            try {
              const parsed = JSON.parse(frame.data) as {
                delta?: unknown;
                saved?: unknown;
              };
              const isSavedFrame = parsed.saved === true;
              const deltaText =
                typeof parsed.delta === "string" ? parsed.delta : "";
              if (deltaText || isSavedFrame) {
                appendDelta(deltaText, isSavedFrame);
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
      if (
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError")
      ) {
        const reason = abortReasonsRef.current.get(controller) ?? "stop";
        if (
          reason === "clear" ||
          reason === "reset" ||
          reason === "unmount" ||
          !isActiveCoachRequest(abortControllerRef.current, controller)
        ) {
          return;
        }
        setHistories((prev) => ({
          ...prev,
          [targetMode]: resolveCoachAbort({
            history: prev[targetMode],
            userTurnId,
            assistantTurnId,
            receivedAnyDelta,
            reason,
            submittedText: trimmed,
          }).history,
        }));
        if (!receivedAnyDelta) {
          setDrafts((prev) => ({ ...prev, [targetMode]: trimmed }));
        }
        return;
      }
      streamError = t.coach.errorGeneric;
    } finally {
      const isCurrent = isActiveCoachRequest(
        abortControllerRef.current,
        controller,
      );
      if (isCurrent) {
        abortControllerRef.current = null;
        streamingModeRef.current = null;
        setStreamingMode(null);
        setAwaitingFirstChunk(false);
      }

      const reason = abortReasonsRef.current.get(controller);
      if (
        !isCurrent ||
        reason === "clear" ||
        reason === "reset" ||
        reason === "unmount"
      ) {
        return;
      }

      if (streamError) {
        setErrors((prev) => ({ ...prev, [targetMode]: streamError }));
        setDrafts((prev) => ({ ...prev, [targetMode]: trimmed }));
        if (receivedAnyDelta) {
          failedTurnsRef.current[targetMode] = { userTurnId, assistantTurnId };
        } else {
          failedTurnsRef.current[targetMode] = null;
          setHistories((prev) => ({
            ...prev,
            [targetMode]: prev[targetMode].filter(
              (item) => item.id !== assistantTurnId && item.id !== userTurnId,
            ),
          }));
        }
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
      className="sheet-surface rounded-[20px] border border-[var(--border)] p-5 lg:p-8"
    >
      {/* Screen-reader live announcement when a streamed reply finishes */}
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {/* Header */}
      <div className="hairline-divider-b flex flex-wrap items-start justify-between gap-3 pb-4">
        <div className="grid min-w-0 flex-1 grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1">
          <span className="row-span-2 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[var(--border-strong)]/70 bg-black/25 text-[var(--primary)]">
            <MessageCircle aria-hidden="true" className="h-4.5 w-4.5" />
          </span>
          <h2
            id="coach-heading"
            className="font-display card-title break-words text-[var(--ink)]"
          >
            {t.coach.heading}
          </h2>
          <p className="col-start-2 break-words text-sm leading-relaxed text-[var(--ink-muted)]">
            {t.coach.subheading}
          </p>
        </div>

        {activeMessages.length > 0 && (
          <button
            type="button"
            onClick={handleClear}
            className="btn-luxury btn-luxury-secondary inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[13px] font-semibold leading-snug"
          >
            <Trash2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span>{t.coach.clear}</span>
          </button>
        )}
      </div>

      {/* Compact 48px segmented mode tabs */}
      <div
        role="tablist"
        aria-label={t.coach.heading}
        className="mt-5 grid min-h-12 grid-cols-2 gap-1 rounded-[12px] border border-[var(--border)]/80 bg-[var(--surface-subtle)]/80 p-0.5"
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
          className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] px-3 py-2 text-center text-[13px] font-semibold leading-snug sm:whitespace-nowrap sm:text-sm ${
            mode === "ask"
              ? "bg-[#2B2518] text-[#E8D3A8]"
              : "chip-luxury text-[var(--ink-muted)] hover:text-[var(--ink)]"
          }`}
        >
          <span className="break-words sm:whitespace-nowrap">
            {t.coach.tabAsk}
          </span>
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
          className={`inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] px-3 py-2 text-center text-[13px] font-semibold leading-snug sm:whitespace-nowrap sm:text-sm ${
            mode === "roleplay"
              ? "bg-[#2B2518] text-[#E8D3A8]"
              : "chip-luxury text-[var(--ink-muted)] hover:text-[var(--ink)]"
          }`}
        >
          <span className="break-words sm:whitespace-nowrap">
            {t.coach.tabRoleplay}
          </span>
        </button>
      </div>

      {/* Active tab panel */}
      <div
        id={mode === "ask" ? "coach-panel-ask" : "coach-panel-roleplay"}
        role="tabpanel"
        aria-labelledby={
          mode === "ask" ? "coach-tab-ask" : "coach-tab-roleplay"
        }
        className="mt-5 space-y-5"
      >
        {/* Quiet context line */}
        {!roleplayLocked && (
          <p className="flex items-start gap-2 text-[13px] leading-relaxed text-[var(--ink-muted)]">
            <ShieldCheck
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)] opacity-80"
            />
            <span className="min-w-0 break-words">
              {audit !== null ? (
                <>
                  <span className="font-medium text-[var(--ink-muted)]">
                    {fillTemplate(t.coach.usingAudit, { lender: lenderDisplay })}
                  </span>
                  <span aria-hidden="true" className="mx-1.5 opacity-55">
                    ·
                  </span>
                  <span>{t.coach.privacyNote}</span>
                </>
              ) : (
                <span>{t.coach.generalModeNote}</span>
              )}
            </span>
          </p>
        )}

        {/* Roleplay locked state when no loan is audited yet */}
        {roleplayLocked ? (
          <div className="rounded-[12px] border border-[var(--marigold)]/55 bg-[var(--marigold-soft)] p-4 text-sm leading-relaxed text-[var(--ink)]">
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
              className="btn-luxury btn-luxury-secondary mt-3 inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[12px] px-4 py-2 text-sm font-semibold leading-snug"
            >
              {t.coach.tabAsk}
            </button>
          </div>
        ) : (
          <>
            {/* Conversation area */}
            <div className="space-y-4">
              {activeMessages.length === 0 && !activeError && (
                <div className="space-y-3">
                  <p className="break-words text-sm leading-[1.6] text-[var(--ink-muted)]">
                    {mode === "ask" ? t.coach.emptyAsk : t.coach.emptyRoleplay}
                  </p>
                  <div>
                    <p className="mb-2.5 break-words text-[13px] font-semibold text-[var(--ink-muted)]">
                      {t.coach.starterHint}
                    </p>
                    <div className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2">
                      {starters.map((question, idx) => (
                        <button
                          key={`${mode}-${audit !== null ? "audited" : "general"}-${idx}`}
                          type="button"
                          disabled={isStreaming}
                          onClick={() => void sendMessage(question, mode)}
                          className="chip-luxury flex h-full min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-[12px] border border-[var(--border-strong)]/60 bg-[var(--surface)]/75 px-4 py-3.5 text-left text-[15px] font-medium leading-snug text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <span className="min-w-0 break-words">{question}</span>
                          <ArrowUpRight
                            aria-hidden="true"
                            className="h-4 w-4 shrink-0 text-[var(--primary)] opacity-80"
                          />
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
                  className="max-h-96 overflow-y-auto pr-0.5"
                >
                  {activeMessages.map((turn, idx) => {
                    const isUser = turn.role === "user";
                    const prevTurn = idx > 0 ? activeMessages[idx - 1] : null;
                    const sameSpeaker = prevTurn?.role === turn.role;
                    const spacingClass =
                      idx === 0 ? "" : sameSpeaker ? "mt-2" : "mt-5";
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
                        className={`${spacingClass} flex flex-col ${
                          isUser ? "items-end" : "items-start"
                        }`}
                      >
                        <span className="mb-1.5 inline-flex items-center gap-1.5 px-1 text-[13px] font-semibold text-[var(--ink-muted)]">
                          {!isUser && (
                            <img
                              src="/favicon.svg"
                              alt=""
                              aria-hidden="true"
                              className="h-4 w-4 shrink-0 rounded-[4px]"
                            />
                          )}
                          <span>
                            {isUser
                              ? t.coach.you
                              : mode === "roleplay"
                                ? t.coach.lender
                                : t.coach.coach}
                          </span>
                        </span>
                        <div
                          className={`max-w-[92%] rounded-[16px] px-[18px] py-4 text-[15px] leading-[1.65] sm:max-w-[80%] sm:text-base ${
                            isUser
                              ? "rounded-tr-[4px] border border-[#9A8559]/55 bg-[#2B2518] text-white"
                              : "rounded-tl-[4px] border border-[var(--border)]/70 border-l-2 border-l-[#D9BF8C] bg-[var(--surface-subtle)] text-[var(--ink)]"
                          }`}
                        >
                          {showTyping ? (
                            <div
                              role="status"
                              className="flex flex-col gap-1 text-[var(--ink-muted)]"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  aria-hidden="true"
                                  className="inline-flex items-center gap-1.5"
                                >
                                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#D9BF8C] motion-reduce:animate-none" />
                                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#D9BF8C] [animation-delay:150ms] motion-reduce:animate-none" />
                                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#D9BF8C] [animation-delay:300ms] motion-reduce:animate-none" />
                                </span>
                                <span className="break-words text-[13px] font-medium">
                                  {t.coach.typing}
                                </span>
                              </div>
                              {showStillWorking && (
                                <p className="break-words text-[13px]">
                                  {t.coach.stillWorking}
                                </p>
                              )}
                            </div>
                          ) : (
                            renderReplyContent(turn.text, mode)
                          )}

                          {turn.saved && !isUser && (
                            <p className="mt-2.5 inline-flex items-start gap-2 text-[13px] font-semibold leading-snug text-[var(--primary-link)]">
                              <BookmarkCheck
                                aria-hidden="true"
                                className="mt-0.5 h-4 w-4 shrink-0"
                              />
                              <span className="break-words">
                                {t.coach.savedNote}
                              </span>
                            </p>
                          )}

                          {turn.stopped && (
                            <p className="mt-2 break-words text-[13px] font-semibold text-[var(--ink-muted)]">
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

              {/* In-chat error banner (uses message surface family + amber icon) */}
              {activeError && (
                <div
                  role="alert"
                  className="flex flex-col gap-3 rounded-[16px] border border-[var(--border)] bg-[var(--surface-subtle)] px-[18px] py-3.5 text-sm text-[var(--ink)] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2.5">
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
                      onClick={() =>
                        void sendMessage(activeDraft, mode, {
                          replaceFailed: true,
                        })
                      }
                      className="btn-luxury btn-luxury-secondary inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[12px] px-3.5 py-2 text-[13px] font-semibold leading-snug"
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

            {/* Shared bordered message composer bar */}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void sendMessage(activeDraft, mode);
              }}
              className="flex flex-col gap-2 rounded-[12px] border border-[var(--border-strong)]/80 bg-[var(--surface-subtle)]/90 p-2.5 transition-colors focus-within:border-[var(--primary)] focus-within:outline focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-[var(--focus)] sm:flex-row sm:items-end"
            >
              <div className="w-full min-w-0 sm:flex-1">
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
                  className="block min-h-[4.25rem] w-full resize-none overflow-y-auto bg-transparent px-2.5 py-2 text-base leading-[1.55] text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none focus-visible:outline-none"
                />
              </div>

              {isStreamingHere ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="btn-luxury btn-luxury-secondary inline-flex min-h-11 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[10px] px-4 py-2.5 text-sm font-semibold leading-snug sm:w-auto"
                >
                  <Square aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>{t.coach.stop}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isStreaming || activeDraft.trim().length === 0}
                  className="btn-luxury btn-luxury-primary inline-flex min-h-11 w-full shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[10px] bg-[var(--primary)] px-4 py-2.5 text-sm font-bold leading-snug text-[#14110A] disabled:cursor-not-allowed disabled:border disabled:border-[#4A4336] disabled:bg-[#2B2720] disabled:text-[#A9966E] sm:w-auto"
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
