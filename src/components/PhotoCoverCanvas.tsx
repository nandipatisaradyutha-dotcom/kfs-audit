import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { Eraser, Undo2 } from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import { fillTemplate } from "../lib/format.ts";
import {
  burnCoversIntoBlob,
  loadImageElement,
  moveCoverRect,
  normalizeCoverRect,
  resizeCoverRect,
  type CoverRect,
  type PreparedImage,
} from "../lib/imagePrep.ts";
import type { Language } from "../types.ts";

interface PhotoCoverCanvasProps {
  language: Language;
  image: PreparedImage;
  disabled: boolean;
  onImageUpdated: (next: PreparedImage) => void;
  onBurningChange: (burning: boolean) => void;
}

const DEFAULT_CURSOR_RECT: CoverRect = {
  x: 0.1,
  y: 0.12,
  width: 0.28,
  height: 0.08,
};

const MOVE_STEP = 0.03;
const RESIZE_STEP = 0.03;

export function PhotoCoverCanvas({
  language,
  image,
  disabled,
  onImageUpdated,
  onBurningChange,
}: PhotoCoverCanvasProps) {
  const t = getMessages(language);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const burnTicketRef = useRef(0);
  const latestImageRef = useRef<PreparedImage>(image);

  const [covers, setCovers] = useState<CoverRect[]>([]);
  const [draftRect, setDraftRect] = useState<CoverRect | null>(null);
  const [cursorRect, setCursorRect] = useState<CoverRect>(DEFAULT_CURSOR_RECT);
  const [isFocused, setIsFocused] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [imageReady, setImageReady] = useState(false);

  latestImageRef.current = image;

  // Reset covers whenever a new underlying photo is selected
  useEffect(() => {
    setCovers([]);
    setDraftRect(null);
    setCursorRect(DEFAULT_CURSOR_RECT);
    setAnnouncement("");
    setImageReady(false);

    const url = URL.createObjectURL(image.cleanBlob);
    let cancelled = false;

    loadImageElement(url)
      .then((img) => {
        if (cancelled) return;
        loadedImgRef.current = img;
        setImageReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          loadedImgRef.current = null;
        }
      })
      .finally(() => {
        URL.revokeObjectURL(url);
      });

    return () => {
      cancelled = true;
    };
  }, [image.cleanBlob]);

  // Paint the live interactive canvas whenever image, covers, draft, or focus changes
  useEffect(() => {
    const canvas = canvasRef.current;
    const img = loadedImgRef.current;
    if (!canvas || !img || !imageReady) return;

    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, image.width, image.height);
    ctx.drawImage(img, 0, 0, image.width, image.height);

    // Draw committed solid black cover rectangles
    ctx.fillStyle = "#000000";
    for (const rect of covers) {
      const rx = Math.floor(rect.x * image.width);
      const ry = Math.floor(rect.y * image.height);
      const rw = Math.ceil(rect.width * image.width);
      const rh = Math.ceil(rect.height * image.height);
      ctx.fillRect(rx, ry, rw, rh);
    }

    // Draw in-progress drag preview
    if (draftRect) {
      const rx = Math.floor(draftRect.x * image.width);
      const ry = Math.floor(draftRect.y * image.height);
      const rw = Math.ceil(draftRect.width * image.width);
      const rh = Math.ceil(draftRect.height * image.height);
      ctx.fillStyle = "#000000";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.lineWidth = Math.max(2, Math.round(image.width / 240));
      ctx.strokeStyle = "#FFB81C";
      ctx.strokeRect(rx, ry, rw, rh);
    }

    // Draw keyboard placement guide when canvas has keyboard focus
    if (isFocused && !draftRect && !disabled) {
      const rx = Math.floor(cursorRect.x * image.width);
      const ry = Math.floor(cursorRect.y * image.height);
      const rw = Math.ceil(cursorRect.width * image.width);
      const rh = Math.ceil(cursorRect.height * image.height);
      const strokeWidth = Math.max(3, Math.round(image.width / 200));

      ctx.save();
      ctx.fillStyle = "rgba(91, 63, 214, 0.22)";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.lineWidth = strokeWidth;
      ctx.setLineDash([strokeWidth * 3, strokeWidth * 2]);
      ctx.strokeStyle = "#FFB81C";
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.restore();
    }
  }, [covers, cursorRect, disabled, draftRect, image.height, image.width, imageReady, isFocused]);

  // Permanently burn covers into the JPEG blob sent to /api/audit
  const commitCovers = useCallback(
    async (nextCovers: CoverRect[], statusMessage: string) => {
      setCovers(nextCovers);
      setAnnouncement(statusMessage);

      const ticket = ++burnTicketRef.current;
      const base = latestImageRef.current;
      onBurningChange(true);

      try {
        const burnedBlob = await burnCoversIntoBlob(
          base.cleanBlob,
          nextCovers,
          base.width,
          base.height,
        );
        if (ticket !== burnTicketRef.current) return;
        onImageUpdated({
          ...base,
          blob: burnedBlob,
          sizeBytes: burnedBlob.size,
          coverCount: nextCovers.length,
        });
      } finally {
        if (ticket === burnTicketRef.current) {
          onBurningChange(false);
        }
      }
    },
    [onBurningChange, onImageUpdated],
  );

  const getNormalizedPoint = (
    event: PointerEvent<HTMLCanvasElement>,
  ): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || !imageReady) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const point = getNormalizedPoint(event);
    if (!point) return;

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStartRef.current = point;
    setDraftRect({ x: point.x, y: point.y, width: 0, height: 0 });
  };

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!dragStartRef.current || disabled) return;
    const point = getNormalizedPoint(event);
    if (!point) return;

    event.preventDefault();
    const start = dragStartRef.current;
    setDraftRect({
      x: Math.min(start.x, point.x),
      y: Math.min(start.y, point.y),
      width: Math.abs(point.x - start.x),
      height: Math.abs(point.y - start.y),
    });
  };

  const finishDrag = (event: PointerEvent<HTMLCanvasElement>, commit: boolean) => {
    if (!dragStartRef.current) return;
    const start = dragStartRef.current;
    dragStartRef.current = null;

    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const point = commit ? getNormalizedPoint(event) : null;
    setDraftRect(null);

    if (!commit || !point) return;
    const normalized = normalizeCoverRect(start.x, start.y, point.x, point.y);
    if (!normalized) return;

    const nextCovers = [...covers, normalized];
    const msg =
      nextCovers.length === 1
        ? fillTemplate(t.input.coverCountOne, { count: 1 })
        : fillTemplate(t.input.coverCountPlural, { count: nextCovers.length });
    void commitCovers(nextCovers, msg);
  };

  const handleUndo = () => {
    if (disabled || covers.length === 0) return;
    const nextCovers = covers.slice(0, -1);
    const msg =
      nextCovers.length === 0
        ? t.input.coverClearedStatus
        : nextCovers.length === 1
          ? fillTemplate(t.input.coverCountOne, { count: 1 })
          : fillTemplate(t.input.coverCountPlural, { count: nextCovers.length });
    void commitCovers(nextCovers, msg);
  };

  const handleClearCovers = () => {
    if (disabled || covers.length === 0) return;
    void commitCovers([], t.input.coverClearedStatus);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (disabled || !imageReady) return;

    if (event.key === "Escape") {
      if (dragStartRef.current) {
        dragStartRef.current = null;
        setDraftRect(null);
      }
      return;
    }

    if (
      (event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === "z"
    ) {
      event.preventDefault();
      handleUndo();
      return;
    }

    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      handleUndo();
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const nextCovers = [...covers, cursorRect];
      const msg =
        nextCovers.length === 1
          ? fillTemplate(t.input.coverCountOne, { count: 1 })
          : fillTemplate(t.input.coverCountPlural, { count: nextCovers.length });
      void commitCovers(nextCovers, msg);
      return;
    }

    const isShift = event.shiftKey;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      setCursorRect((prev) =>
        isShift
          ? resizeCoverRect(prev, -RESIZE_STEP, 0)
          : moveCoverRect(prev, -MOVE_STEP, 0),
      );
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      setCursorRect((prev) =>
        isShift
          ? resizeCoverRect(prev, RESIZE_STEP, 0)
          : moveCoverRect(prev, MOVE_STEP, 0),
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setCursorRect((prev) =>
        isShift
          ? resizeCoverRect(prev, 0, -RESIZE_STEP)
          : moveCoverRect(prev, 0, -MOVE_STEP),
      );
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setCursorRect((prev) =>
        isShift
          ? resizeCoverRect(prev, 0, RESIZE_STEP)
          : moveCoverRect(prev, 0, MOVE_STEP),
      );
    }
  };

  const countLabel =
    covers.length === 0
      ? null
      : covers.length === 1
        ? fillTemplate(t.input.coverCountOne, { count: 1 })
        : fillTemplate(t.input.coverCountPlural, { count: covers.length });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 break-words text-sm font-medium leading-relaxed text-[var(--ink)]">
          {t.input.coverHint}
        </p>
        {countLabel && (
          <span className="shrink-0 rounded-lg bg-[var(--marigold-soft)] px-2.5 py-1 text-xs font-bold text-[var(--ink)]">
            {countLabel}
          </span>
        )}
      </div>

      {/* Canvas wrapper leaves normal page scrolling outside the canvas */}
      <div className="overflow-hidden rounded-xl border border-[var(--border-strong)] bg-white">
        <canvas
          ref={canvasRef}
          tabIndex={disabled ? -1 : 0}
          role="application"
          aria-label={t.input.coverCanvasLabel}
          aria-describedby="kfs-cover-keyboard-hint"
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishDrag(e, true)}
          onPointerCancel={(e) => finishDrag(e, false)}
          onKeyDown={handleKeyDown}
          className="block h-auto w-full cursor-crosshair touch-none select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-2"
        />
      </div>

      <p
        id="kfs-cover-keyboard-hint"
        className="break-words text-xs leading-relaxed text-[var(--ink-muted)]"
      >
        {t.input.coverKeyboardHint}
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={handleUndo}
          disabled={disabled || covers.length === 0}
          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm font-semibold leading-snug text-[var(--ink)] transition-colors hover:bg-[var(--primary-soft)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Undo2 aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{t.input.coverUndo}</span>
        </button>

        <button
          type="button"
          onClick={handleClearCovers}
          disabled={disabled || covers.length === 0}
          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm font-semibold leading-snug text-[var(--ink)] transition-colors hover:bg-[var(--primary-soft)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Eraser aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{t.input.coverClear}</span>
        </button>
      </div>

      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </div>
  );
}
