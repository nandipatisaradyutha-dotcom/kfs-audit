/**
 * Interactive Loan Lens hero: a banknote-like fictional loan offer where all
 * printed text lives in the left 55%, while the smaller magnifying glass rests
 * cleanly in the quiet right 45%. Dragging or sliding moves the lens over the
 * offer to reveal the true cost. Numbers derive from SAMPLE_TERMS.red_flag.
 */

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent,
} from "react";
import { ArrowDown, Search } from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import { fillTemplate, formatInr, formatPercent } from "../lib/format.ts";
import {
  LENS_INTRO_DURATION_MS,
  LENS_INTRO_START_POINT,
  LENS_RADIUS,
  LENS_REST_POINT,
  LENS_RING_STROKE,
  LENS_TRUTH_LAYOUT,
  LENS_VIEWBOX_HEIGHT,
  LENS_VIEWBOX_WIDTH,
  LENS_Y,
  NOTE_BOUNDS,
  OFFER_TEXT_LEFT_X,
  OFFER_ZONE_SPLIT_X,
  RED_FLAG_LENS_AUDIT,
  clampLensPoint,
  introSweepPoint,
  lensHandleSegment,
  pointAlongLensPath,
  sliderValueForPoint,
  splitBalancedLines,
  wrapSvgLines,
  type LensPoint,
} from "../lib/lens.ts";
import type { Language } from "../types.ts";

interface LoanLensProps {
  language: Language;
  isAuditing: boolean;
  onCheckMyLoan: () => void;
  onSeeOfferAudited: () => void;
}

const ROSETTE_ANGLES = [0, 30, 60, 90, 120, 150];

function Rosette({ cx, cy, scale = 1 }: { cx: number; cy: number; scale?: number }) {
  const rx = 44 * scale;
  const ry = 14 * scale;
  return (
    <g fill="none" stroke="rgba(110,84,34,0.20)" strokeWidth="1">
      {ROSETTE_ANGLES.map((angle) => (
        <ellipse
          key={angle}
          cx={cx}
          cy={cy}
          rx={rx}
          ry={ry}
          transform={`rotate(${angle} ${cx} ${cy})`}
        />
      ))}
      <circle cx={cx} cy={cy} r={22 * scale} stroke="rgba(110,84,34,0.24)" />
      <circle cx={cx} cy={cy} r={10 * scale} stroke="rgba(110,84,34,0.20)" />
    </g>
  );
}

export function LoanLens({
  language,
  isAuditing,
  onCheckMyLoan,
  onSeeOfferAudited,
}: LoanLensProps) {
  const t = getMessages(language);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const sliderId = `${uid}-slider`;
  const noteClipId = `${uid}-note-clip`;
  const lensClipId = `${uid}-lens-clip`;
  const offerGradId = `${uid}-offer-grad`;
  const xrayGridId = `${uid}-xray-grid`;
  const lensShadowId = `${uid}-lens-shadow`;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const userInteractedRef = useRef(false);
  const currentPosRef = useRef<LensPoint>(LENS_REST_POINT);
  const targetPosRef = useRef<LensPoint>(LENS_REST_POINT);

  const [pos, setPos] = useState<LensPoint>(LENS_REST_POINT);
  const [sliderValue, setSliderValue] = useState(100);

  const prefersReducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const stopRaf = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  const setImmediatePos = (next: LensPoint) => {
    currentPosRef.current = next;
    targetPosRef.current = next;
    setPos(next);
  };

  const startEaseLoop = () => {
    if (rafRef.current !== null) return;
    const step = () => {
      const curr = currentPosRef.current;
      const target = targetPosRef.current;
      const dx = target.x - curr.x;
      const dy = target.y - curr.y;

      if (Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25) {
        currentPosRef.current = target;
        setPos(target);
        rafRef.current = null;
        return;
      }

      const next = clampLensPoint(curr.x + dx * 0.18, curr.y + dy * 0.18);
      if (Math.hypot(next.x - curr.x, next.y - curr.y) < 0.25) {
        currentPosRef.current = target;
        setPos(target);
        rafRef.current = null;
        return;
      }
      currentPosRef.current = next;
      setPos(next);
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
  };

  const moveTarget = (next: LensPoint) => {
    const clamped = clampLensPoint(next.x, next.y);
    userInteractedRef.current = true;
    if (prefersReducedMotion()) {
      stopRaf();
      setImmediatePos(clamped);
      return;
    }
    targetPosRef.current = clamped;
    startEaseLoop();
  };

  // One-shot opening movement staying strictly inside the quiet right 45% zone
  useEffect(() => {
    if (prefersReducedMotion()) {
      setImmediatePos(LENS_REST_POINT);
      return;
    }

    setImmediatePos(LENS_INTRO_START_POINT);
    let startedAt: number | null = null;

    const animateIntro = (timestamp: number) => {
      if (userInteractedRef.current) {
        rafRef.current = null;
        return;
      }
      if (startedAt === null) {
        startedAt = timestamp;
      }
      const fraction = Math.min(
        (timestamp - startedAt) / LENS_INTRO_DURATION_MS,
        1,
      );
      const point = introSweepPoint(fraction);
      currentPosRef.current = point;
      targetPosRef.current = point;
      setPos(point);

      if (fraction < 1) {
        rafRef.current = window.requestAnimationFrame(animateIntro);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(animateIntro);
    return () => {
      stopRaf();
    };
  }, []);

  const clientToViewBox = (clientX: number, clientY: number): LensPoint | null => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return clampLensPoint(
      ((clientX - rect.left) / rect.width) * LENS_VIEWBOX_WIDTH,
      ((clientY - rect.top) / rect.height) * LENS_VIEWBOX_HEIGHT,
    );
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    isDraggingRef.current = true;
    const pt = clientToViewBox(event.clientX, event.clientY);
    if (pt) {
      moveTarget(pt);
      setSliderValue(sliderValueForPoint(pt));
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
  };

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType !== "mouse" && !isDraggingRef.current) return;
    const pt = clientToViewBox(event.clientX, event.clientY);
    if (pt) {
      moveTarget(pt);
      setSliderValue(sliderValueForPoint(pt));
    }
  };

  const handlePointerUp = (event: PointerEvent<SVGSVGElement>) => {
    isDraggingRef.current = false;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleSliderChange = (event: ChangeEvent<HTMLInputElement>) => {
    const nextValue = Number(event.target.value);
    setSliderValue(nextValue);
    moveTarget(pointAlongLensPath(nextValue / 100));
  };

  // Numbers derived directly from red_flag sample terms via audit()
  const { terms, numbers } = RED_FLAG_LENS_AUDIT;
  const lenderName = terms.lender_name ?? "";
  const principalText = formatInr(terms.principal, t);
  const offerRateText = t.lens.offerRate;
  const emiLineText = fillTemplate(t.lens.offerEmi, {
    emi: formatInr(numbers.emi_used, t),
    months: terms.tenure_months ?? 0,
  });

  const truthLabelText = t.lens.truthLabel;
  const netDisbursedText = formatInr(numbers.net_disbursed, t);
  const truthAprText = fillTemplate(t.lens.truthApr, {
    apr: formatPercent(numbers.true_apr_percent, t),
  });
  const truthFeesText = fillTemplate(t.lens.truthFees, {
    fees: formatInr(numbers.upfront_fees, t),
  });
  const sampleCaption = t.lens.fictionalSample;

  const emiLines = wrapSvgLines(emiLineText, 18);
  const rateLines = wrapSvgLines(offerRateText, 20);
  const truthLabelLines = splitBalancedLines(truthLabelText, "top");
  const truthFeesLines = splitBalancedLines(truthFeesText, "bottom");
  const smallTruthFontSize = LENS_TRUTH_LAYOUT.smallFontSizeByLang[language];
  const bigTruthFontSize = LENS_TRUTH_LAYOUT.bigFontSize;

  // Keep handle strictly inside the banknote bounds so it never crosses text or clips
  const { x1: handleX1, y1: handleY1, x2: handleX2, y2: handleY2 } =
    lensHandleSegment(pos);

  // Keep truth copy centred inside the glass wherever the lens moves
  const truthCenterX = pos.x;
  const truthCenterY = pos.y;

  const sliderValueText =
    sliderValue >= 95
      ? `${sliderValue}% — ${truthLabelText} ${netDisbursedText}, ${truthAprText}`
      : sliderValue <= 15
        ? `${sliderValue}% — ${offerRateText}, ${emiLineText}`
        : `${sliderValue}% — ${truthAprText}, ${truthFeesText}`;

  const svgAriaLabel = fillTemplate(t.lens.ariaLabel, {
    lender: lenderName,
    principal: principalText,
    rate: offerRateText,
    emiLine: emiLineText,
    truthLabel: truthLabelText,
    net: netDisbursedText,
    aprLine: truthAprText,
    feesLine: truthFeesText,
    sample: sampleCaption,
  });

  return (
    <section
      aria-labelledby="hero-heading"
      className="relative mb-6 pb-4 pt-2 md:mb-10 md:pb-8 md:pt-8 lg:mb-12 lg:pb-12 lg:pt-10"
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-center md:gap-x-12 md:gap-y-5 lg:gap-x-[72px]">
        {/* Heading + subheading (1st on phone, top-left on tablet/desktop) */}
        <div className="hero-enter-heading order-1 md:col-span-6 md:col-start-1 md:row-start-1 md:self-end">
          <h1
            id="hero-heading"
            className="font-display hero-title break-words text-balance text-[var(--ink)]"
          >
            {t.intro.heading}
          </h1>
          <p className="mt-2.5 max-w-xl break-words text-base leading-[1.55] text-[var(--ink-muted)] md:mt-4 md:leading-[1.6]">
            {t.intro.subheading}
          </p>
        </div>

        {/* Interactive Loan Lens (2nd on phone, right column vertically centred from 768px up) */}
        <div className="hero-enter-lens banknote-stage order-2 mx-auto w-full max-w-[520px] md:col-span-6 md:col-start-7 md:row-span-2 md:row-start-1 md:ml-auto md:mr-0 md:self-center">
          <svg
            ref={svgRef}
            role="img"
            aria-label={svgAriaLabel}
            viewBox={`0 0 ${LENS_VIEWBOX_WIDTH} ${LENS_VIEWBOX_HEIGHT}`}
            width="100%"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="banknote-shadow relative z-10 block h-auto w-full cursor-grab overflow-visible select-none touch-pan-y active:cursor-grabbing"
          >
            <defs>
              <linearGradient
                id={offerGradId}
                x1="0%"
                y1="0%"
                x2="100%"
                y2="100%"
              >
                <stop offset="0%" stopColor="#EAD7AE" />
                <stop offset="100%" stopColor="#B6955A" />
              </linearGradient>

              <pattern
                id={xrayGridId}
                width="24"
                height="24"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 24 0 L 0 0 0 24"
                  fill="none"
                  stroke="rgba(217,191,140,0.14)"
                  strokeWidth="1"
                />
              </pattern>

              <clipPath id={noteClipId}>
                <rect
                  x={NOTE_BOUNDS.x}
                  y={NOTE_BOUNDS.y}
                  width={NOTE_BOUNDS.width}
                  height={NOTE_BOUNDS.height}
                  rx={NOTE_BOUNDS.rx}
                />
              </clipPath>

              <clipPath id={lensClipId}>
                <circle cx={pos.x} cy={pos.y} r={LENS_RADIUS} />
              </clipPath>

              <filter
                id={lensShadowId}
                x="-35%"
                y="-35%"
                width="170%"
                height="170%"
              >
                <feDropShadow
                  dx="0"
                  dy="8"
                  stdDeviation="8"
                  floodColor="#000000"
                  floodOpacity="0.58"
                />
              </filter>
            </defs>

            {/* Base layer: The champagne gold loan offer note */}
            <g clipPath={`url(#${noteClipId})`}>
              <rect
                x={NOTE_BOUNDS.x}
                y={NOTE_BOUNDS.y}
                width={NOTE_BOUNDS.width}
                height={NOTE_BOUNDS.height}
                rx={NOTE_BOUNDS.rx}
                fill={`url(#${offerGradId})`}
              />

              {/* Subtle guilloché pattern across the quiet right 45% area and edges */}
              <g fill="none" stroke="rgba(110,84,34,0.18)" strokeWidth="1.2">
                <path d="M0 92 Q60 62 120 92 T240 92 T360 92 T480 92" />
                <path d="M0 102 Q60 132 120 102 T240 102 T360 102 T480 102" />
                <path d="M0 222 Q60 192 120 222 T240 222 T360 222 T480 222" />
                <path d="M0 232 Q60 262 120 232 T240 232 T360 232 T480 232" />
              </g>
              <Rosette cx={368} cy={168} scale={1.18} />
              <Rosette cx={426} cy={272} scale={0.78} />

              {/* Subtle vertical guide separating offer copy (left 55%) from quiet lens zone (right 45%) */}
              <line
                x1={OFFER_ZONE_SPLIT_X}
                y1={NOTE_BOUNDS.y + 22}
                x2={OFFER_ZONE_SPLIT_X}
                y2={NOTE_BOUNDS.y + NOTE_BOUNDS.height - 22}
                stroke="rgba(110,84,34,0.18)"
                strokeWidth="1"
                strokeDasharray="3 5"
              />

              {/* Inner banknote frame */}
              <rect
                x={NOTE_BOUNDS.x + 10}
                y={NOTE_BOUNDS.y + 10}
                width={NOTE_BOUNDS.width - 20}
                height={NOTE_BOUNDS.height - 20}
                rx={15}
                fill="none"
                stroke="rgba(110,84,34,0.34)"
                strokeWidth="1.2"
              />

              {/* All printed offer text: left-aligned inside left 55% (>= 13px on screen via >= 19 viewBox units) */}
              <text
                x={OFFER_TEXT_LEFT_X}
                y={LENS_Y.lender}
                textAnchor="start"
                fill="rgba(20,17,10,0.82)"
                fontSize="19"
                fontWeight="600"
              >
                {lenderName}
              </text>
              <text
                x={OFFER_TEXT_LEFT_X}
                y={LENS_Y.principal}
                textAnchor="start"
                fill="#14110A"
                fontSize="44"
                fontWeight="800"
                className="tabular-nums"
              >
                {principalText}
              </text>
              <text
                x={OFFER_TEXT_LEFT_X}
                y={LENS_Y.rate}
                textAnchor="start"
                fill="#14110A"
                fontSize="19"
                fontWeight="700"
              >
                {rateLines.map((line, i) => (
                  <tspan key={i} x={OFFER_TEXT_LEFT_X} dy={i === 0 ? 0 : 22}>
                    {line}
                  </tspan>
                ))}
              </text>
              <text
                x={OFFER_TEXT_LEFT_X}
                y={rateLines.length > 1 ? LENS_Y.emi + 16 : LENS_Y.emi}
                textAnchor="start"
                fill="rgba(20,17,10,0.90)"
                fontSize="19"
                fontWeight="500"
              >
                {emiLines.map((line, i) => (
                  <tspan key={i} x={OFFER_TEXT_LEFT_X} dy={i === 0 ? 0 : 23}>
                    {line}
                  </tspan>
                ))}
              </text>
              <text
                x={OFFER_TEXT_LEFT_X}
                y={LENS_Y.caption}
                textAnchor="start"
                fill="rgba(20,17,10,0.78)"
                fontSize="19"
                fontWeight="500"
              >
                {sampleCaption}
              </text>

              {/* Truth layer: clipped to the circular lens and centred on the lens position */}
              <g clipPath={`url(#${lensClipId})`}>
                <rect
                  x={NOTE_BOUNDS.x}
                  y={NOTE_BOUNDS.y}
                  width={NOTE_BOUNDS.width}
                  height={NOTE_BOUNDS.height}
                  rx={NOTE_BOUNDS.rx}
                  fill="#0E0E0F"
                />
                <rect
                  x={NOTE_BOUNDS.x}
                  y={NOTE_BOUNDS.y}
                  width={NOTE_BOUNDS.width}
                  height={NOTE_BOUNDS.height}
                  rx={NOTE_BOUNDS.rx}
                  fill={`url(#${xrayGridId})`}
                />
                <rect
                  x={NOTE_BOUNDS.x + 10}
                  y={NOTE_BOUNDS.y + 10}
                  width={NOTE_BOUNDS.width - 20}
                  height={NOTE_BOUNDS.height - 20}
                  rx={15}
                  fill="none"
                  stroke="rgba(217,191,140,0.34)"
                  strokeWidth="1.2"
                />

                {/* Truth copy follows the lens, vertically centred with balanced two-line label and fees */}
                <text
                  x={truthCenterX}
                  y={truthCenterY + LENS_TRUTH_LAYOUT.y.labelLine1}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize={smallTruthFontSize}
                  fontWeight="600"
                >
                  {truthLabelLines.map((line, i) => (
                    <tspan
                      key={i}
                      x={truthCenterX}
                      y={
                        truthCenterY +
                        (i === 0
                          ? truthLabelLines.length === 1
                            ? LENS_TRUTH_LAYOUT.y.labelLine2
                            : LENS_TRUTH_LAYOUT.y.labelLine1
                          : LENS_TRUTH_LAYOUT.y.labelLine2)
                      }
                    >
                      {line}
                    </tspan>
                  ))}
                </text>
                <text
                  x={truthCenterX}
                  y={truthCenterY + LENS_TRUTH_LAYOUT.y.amount}
                  textAnchor="middle"
                  fill="#D9BF8C"
                  fontSize={bigTruthFontSize}
                  fontWeight="800"
                  className="tabular-nums"
                >
                  {netDisbursedText}
                </text>
                <text
                  x={truthCenterX}
                  y={truthCenterY + LENS_TRUTH_LAYOUT.y.apr}
                  textAnchor="middle"
                  fill="#E8D3A8"
                  fontSize={smallTruthFontSize}
                  fontWeight="700"
                  className="tabular-nums"
                >
                  {truthAprText}
                </text>
                <text
                  x={truthCenterX}
                  y={truthCenterY + LENS_TRUTH_LAYOUT.y.feesLine1}
                  textAnchor="middle"
                  fill="#F4F4F6"
                  fontSize={smallTruthFontSize}
                  fontWeight="500"
                  className="tabular-nums"
                >
                  {truthFeesLines.map((line, i) => (
                    <tspan
                      key={i}
                      x={truthCenterX}
                      y={
                        truthCenterY +
                        (i === 0
                          ? LENS_TRUTH_LAYOUT.y.feesLine1
                          : LENS_TRUTH_LAYOUT.y.feesLine2)
                      }
                    >
                      {line}
                    </tspan>
                  ))}
                </text>
              </g>
            </g>

            {/* Outer note border crisp edge */}
            <rect
              x={NOTE_BOUNDS.x}
              y={NOTE_BOUNDS.y}
              width={NOTE_BOUNDS.width}
              height={NOTE_BOUNDS.height}
              rx={NOTE_BOUNDS.rx}
              fill="none"
              stroke="rgba(110,84,34,0.40)"
              strokeWidth="1.5"
            />

            {/* Magnifying glass overlay: shadow, gold handle staying inside note bounds, pale gold ring */}
            <g filter={`url(#${lensShadowId})`} pointerEvents="none">
              <line
                x1={handleX1}
                y1={handleY1}
                x2={handleX2}
                y2={handleY2}
                stroke="#14110A"
                strokeWidth="16"
                strokeLinecap="round"
              />
              <line
                x1={handleX1}
                y1={handleY1}
                x2={handleX2}
                y2={handleY2}
                stroke="#C9A766"
                strokeWidth="12"
                strokeLinecap="round"
              />
              <circle
                cx={pos.x}
                cy={pos.y}
                r={LENS_RADIUS}
                fill="none"
                stroke="#F3E6C8"
                strokeWidth={LENS_RING_STROKE}
              />
            </g>
            <g pointerEvents="none">
              <circle
                cx={pos.x}
                cy={pos.y}
                r={LENS_RADIUS - LENS_RING_STROKE / 2 - 1}
                fill="none"
                stroke="rgba(243,230,200,0.45)"
                strokeWidth="1.2"
              />
            </g>
          </svg>

          {/* Keyboard & screen-reader slider + short hint */}
          <div className="relative z-10 mt-2 md:mt-3">
            <div className="flex items-center gap-3">
              <label
                htmlFor={sliderId}
                className="shrink-0 whitespace-nowrap text-[13px] font-semibold text-[var(--ink)]"
              >
                {t.lens.moveLens}
              </label>
              <input
                id={sliderId}
                type="range"
                min={0}
                max={100}
                step={1}
                value={sliderValue}
                aria-valuetext={sliderValueText}
                onChange={handleSliderChange}
                className="lens-slider min-w-0 flex-1"
              />
            </div>
            <p className="mt-0.5 text-center text-[13px] leading-relaxed text-[var(--ink-muted)] md:text-left">
              {t.lens.hint}
            </p>
          </div>
        </div>

        {/* Action buttons (3rd on phone, below heading/subheading from 768px up) */}
        <div className="order-3 flex flex-col gap-2.5 sm:flex-row sm:flex-wrap md:col-span-6 md:col-start-1 md:row-start-2 md:self-start md:pt-1">
          <button
            type="button"
            onClick={onCheckMyLoan}
            className="btn-luxury btn-luxury-primary inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-[var(--primary)] px-6 py-3 text-center text-base font-bold leading-snug text-[#14110A] sm:w-auto"
          >
            <ArrowDown aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>{t.lens.checkMyLoan}</span>
          </button>

          <button
            type="button"
            onClick={onSeeOfferAudited}
            disabled={isAuditing}
            className="btn-luxury btn-luxury-secondary inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] px-6 py-3 text-center text-base font-semibold leading-snug disabled:cursor-not-allowed sm:w-auto"
          >
            <Search aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>{t.lens.seeOfferAudited}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
