/**
 * Decorative document scanning overlay rendered strictly above the photo or text area.
 * Purely visual (aria-hidden, pointer-events-none, absolutely positioned); never blocks
 * pointer interaction, never alters uploaded images, and uses transform + opacity only.
 */

interface ScanOverlayProps {
  active: boolean;
  mode?: "loop" | "once";
}

export function ScanOverlay({ active, mode = "loop" }: ScanOverlayProps) {
  if (!active) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      data-scan-overlay="true"
      data-scan-mode={mode}
      className="pointer-events-none absolute inset-0 z-10 rounded-xl"
    >
      {/* Four thin champagne gold corner brackets framing the document */}
      <span className="pointer-events-none absolute left-0 top-0 h-3.5 w-3.5 rounded-tl-md border-l border-t border-[#D9BF8C]/85" />
      <span className="pointer-events-none absolute right-0 top-0 h-3.5 w-3.5 rounded-tr-md border-r border-t border-[#D9BF8C]/85" />
      <span className="pointer-events-none absolute bottom-0 left-0 h-3.5 w-3.5 rounded-bl-md border-b border-l border-[#D9BF8C]/85" />
      <span className="pointer-events-none absolute bottom-0 right-0 h-3.5 w-3.5 rounded-br-md border-b border-r border-[#D9BF8C]/85" />

      {/* Gliding champagne line with soft trail (hidden under prefers-reduced-motion) */}
      <div className="scan-beam-track">
        <div className={mode === "loop" ? "scan-beam-loop" : "scan-beam-once"}>
          <div className="scan-beam-trail" />
          <div className="scan-beam-line" />
        </div>
      </div>
    </div>
  );
}
