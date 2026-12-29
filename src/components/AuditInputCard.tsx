import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronRight,
  FileText,
  ImagePlus,
  Loader2,
  RotateCcw,
  Shield,
  Trash2,
} from "lucide-react";
import { getMessages } from "../i18n/index.ts";
import { fillTemplate } from "../lib/format.ts";
import {
  isAllowedImageFile,
  prepareImageForUpload,
  type PreparedImage,
} from "../lib/imagePrep.ts";
import type { Language, SampleKey, SamplesMap } from "../types.ts";
import { PhotoCoverCanvas } from "./PhotoCoverCanvas.tsx";
import { ScanOverlay } from "./ScanOverlay.tsx";

interface AuditInputCardProps {
  language: Language;
  text: string;
  onTextChange: (value: string) => void;
  selectedSample: SampleKey | null;
  onSelectSample: (key: SampleKey) => void;
  samples: SamplesMap | null;
  preparedImage: PreparedImage | null;
  onImagePrepared: (image: PreparedImage | null) => void;
  onSubmit: () => void;
  isAuditing: boolean;
  error: string | null;
  onRetry: () => void;
  isCollapsed: boolean;
  onCheckAnother: () => void;
}

const SAMPLE_ORDER: SampleKey[] = ["fair", "check", "red_flag"];

export function AuditInputCard({
  language,
  text,
  onTextChange,
  selectedSample,
  onSelectSample,
  samples,
  preparedImage,
  onImagePrepared,
  onSubmit,
  isAuditing,
  error,
  onRetry,
  isCollapsed,
  onCheckAnother,
}: AuditInputCardProps) {
  const t = getMessages(language);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadErrorKey, setUploadErrorKey] = useState<
    "invalidImageType" | "imageReadError" | null
  >(null);
  const [isPreparingImage, setIsPreparingImage] = useState(false);
  const [isBurningCovers, setIsBurningCovers] = useState(false);
  const [pulseScanKey, setPulseScanKey] = useState(0);
  const [showOnceScan, setShowOnceScan] = useState(false);
  const prevSampleRef = useRef<SampleKey | null>(selectedSample);

  const triggerOnceScan = () => {
    setPulseScanKey((prev) => prev + 1);
    setShowOnceScan(true);
  };

  useEffect(() => {
    if (selectedSample && selectedSample !== prevSampleRef.current) {
      triggerOnceScan();
    }
    prevSampleRef.current = selectedSample;
  }, [selectedSample]);

  useEffect(() => {
    if (!showOnceScan) return;
    const timer = window.setTimeout(() => {
      setShowOnceScan(false);
    }, 1150);
    return () => {
      window.clearTimeout(timer);
    };
  }, [showOnceScan, pulseScanKey]);

  const scanOverlayNode = isAuditing ? (
    <ScanOverlay active mode="loop" />
  ) : showOnceScan ? (
    <ScanOverlay key={pulseScanKey} active mode="once" />
  ) : null;

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setUploadErrorKey(null);

    if (!isAllowedImageFile(file)) {
      setUploadErrorKey("invalidImageType");
      return;
    }

    setIsPreparingImage(true);
    try {
      const prepared = await prepareImageForUpload(file);
      if (preparedImage) {
        URL.revokeObjectURL(preparedImage.previewUrl);
      }
      onImagePrepared(prepared);
      triggerOnceScan();
    } catch {
      setUploadErrorKey("imageReadError");
    } finally {
      setIsPreparingImage(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    void handleFile(file);
  };

  const handleRemoveImage = () => {
    if (preparedImage) {
      URL.revokeObjectURL(preparedImage.previewUrl);
    }
    onImagePrepared(null);
    setUploadErrorKey(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  if (isCollapsed) {
    const sourceLabel = preparedImage
      ? fillTemplate(t.input.sourcePhoto, { name: preparedImage.originalName })
      : selectedSample
        ? fillTemplate(t.input.sourceSample, {
            label: t.input.sampleLabels[selectedSample],
          })
        : t.input.sourceText;

    return (
      <section
        aria-label={t.input.collapsedHeading}
        className="soft-surface flex flex-col gap-4 rounded-[20px] border border-[var(--border)] p-5 sm:flex-row sm:items-center sm:justify-between lg:px-8 lg:py-5"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[var(--border-strong)]/70 bg-black/25 text-[var(--primary)]">
            <FileText aria-hidden="true" className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-[var(--ink-muted)]">
              {t.input.collapsedHeading}
            </p>
            <p className="break-words text-sm font-semibold text-[var(--ink)]">
              {sourceLabel}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onCheckAnother}
          className="btn-luxury btn-luxury-secondary inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] px-4 py-2 text-center text-sm font-semibold leading-snug sm:w-auto sm:shrink-0"
        >
          <RotateCcw aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{t.input.checkAnotherButton}</span>
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6 lg:space-y-8">
      <section
        id="kfs-upload-card"
        className="sheet-surface scroll-mt-24 rounded-[20px] border border-[var(--border)] p-5 sm:scroll-mt-28 lg:p-8"
      >
        <div className="space-y-6">
          <div>
            <h2 className="font-display card-title break-words text-[var(--ink)]">
              {t.input.photoHeading}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-[var(--ink-muted)]">
              {t.input.photoHint}
            </p>

            {/* File input WITHOUT capture attribute so phones offer gallery + camera */}
            <input
              ref={fileInputRef}
              id="kfs-photo-input"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/*"
              aria-label={t.input.choosePhoto}
              tabIndex={-1}
              className="sr-only"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                void handleFile(file);
              }}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`mt-5 rounded-[12px] border border-dashed p-8 ${
                isDragging
                  ? "border-[var(--primary)] bg-[#2B2518]"
                  : uploadErrorKey
                    ? "border-[var(--danger)] bg-[var(--danger-soft)]"
                    : "dropzone-luxury border-[var(--border-strong)]/75 bg-[#222225]"
              }`}
            >
              {isPreparingImage ? (
                <div className="flex min-h-24 items-center justify-center gap-3 text-sm font-semibold text-[var(--ink)]">
                  <Loader2
                    aria-hidden="true"
                    className="h-5 w-5 shrink-0 animate-spin text-[var(--primary)]"
                  />
                  <span>{t.input.loadingText}</span>
                </div>
              ) : preparedImage ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                        <CheckCircle2
                          aria-hidden="true"
                          className="h-4 w-4 shrink-0 text-[var(--safe-ink)]"
                        />
                        <span className="break-all">
                          {preparedImage.originalName}
                        </span>
                      </div>
                      <p className="text-[13px] leading-relaxed text-[var(--ink-muted)]">
                        {t.input.photoReady}
                      </p>
                      <p className="tabular-nums text-[13px] text-[var(--ink-muted)]">
                        {fillTemplate(t.input.photoMeta, {
                          width: preparedImage.width,
                          height: preparedImage.height,
                          sizeKb: Math.max(
                            1,
                            Math.round(preparedImage.sizeBytes / 1024),
                          ),
                        })}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        id="kfs-replace-photo-btn"
                        type="button"
                        disabled={isAuditing || isBurningCovers}
                        onClick={() => fileInputRef.current?.click()}
                        className="btn-luxury btn-luxury-secondary min-h-11 cursor-pointer rounded-[12px] px-4 py-2 text-sm font-semibold leading-snug disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {t.input.replacePhoto}
                      </button>
                      <button
                        type="button"
                        disabled={isAuditing || isBurningCovers}
                        onClick={handleRemoveImage}
                        className="btn-luxury btn-luxury-secondary inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[12px] px-4 py-2 text-sm font-semibold leading-snug disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Trash2 aria-hidden="true" className="h-4 w-4 shrink-0" />
                        <span>{t.input.removePhoto}</span>
                      </button>
                    </div>
                  </div>

                  <PhotoCoverCanvas
                    language={language}
                    image={preparedImage}
                    disabled={isAuditing}
                    onImageUpdated={onImagePrepared}
                    onBurningChange={setIsBurningCovers}
                    scanOverlay={scanOverlayNode}
                  />
                </div>
              ) : (
                <div className="flex flex-col items-center gap-4 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-[12px] border border-[var(--border-strong)]/80 bg-[var(--surface)] text-[var(--primary)]">
                    <FileText aria-hidden="true" className="h-6 w-6" />
                  </span>
                  <p className="text-base font-medium leading-snug text-[var(--ink)]">
                    {isDragging ? t.input.dragActive : t.input.dragPrompt}
                  </p>
                  <button
                    id="kfs-choose-photo-btn"
                    type="button"
                    disabled={isAuditing}
                    onClick={() => fileInputRef.current?.click()}
                    className="btn-luxury btn-luxury-secondary inline-flex min-h-11 w-full max-w-xs cursor-pointer items-center justify-center gap-2 rounded-[12px] px-5 py-2.5 text-center text-sm font-semibold leading-snug disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                  >
                    <ImagePlus aria-hidden="true" className="h-4 w-4 shrink-0" />
                    <span>{t.input.choosePhoto}</span>
                  </button>
                </div>
              )}
            </div>

            {uploadErrorKey && (
              <div
                role="alert"
                className="mt-2.5 flex items-start gap-2 rounded-lg bg-[var(--danger-soft)] px-3 py-2 text-sm font-semibold text-[var(--danger-ink)]"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0"
                />
                <span className="break-words">{t.input[uploadErrorKey]}</span>
              </div>
            )}

            <p className="mt-3 flex items-start gap-2 text-[13px] leading-relaxed text-[var(--ink-muted)]">
              <Shield
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)] opacity-85"
              />
              <span>{t.input.photoPrivacyWarning}</span>
            </p>
          </div>

          <div className="flex items-center gap-3" aria-hidden="true">
            <div className="hairline-fade-left h-px flex-1" />
            <span className="text-center text-[13px] font-semibold text-[var(--ink-muted)]">
              {t.input.orDivider}
            </span>
            <div className="hairline-fade-right h-px flex-1" />
          </div>

          <div>
            <label
              htmlFor="kfs-text-input"
              className="block text-sm font-semibold text-[var(--ink)]"
            >
              {t.input.textLabel}
            </label>
            <div className="relative mt-2">
              <textarea
                id="kfs-text-input"
                rows={5}
                value={text}
                onChange={(e) => onTextChange(e.target.value)}
                disabled={isAuditing}
                placeholder={t.input.textPlaceholder}
                className="block w-full resize-y rounded-[12px] border border-[var(--border-strong)]/75 bg-[#222225] p-4 text-base leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--primary)] focus:bg-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-60"
              />
              {!preparedImage && scanOverlayNode}
            </div>
            {selectedSample && (
              <p className="mt-2 break-words text-[13px] font-semibold leading-relaxed text-[var(--primary-link)]">
                {fillTemplate(t.input.sampleLoaded, {
                  label: t.input.sampleLabels[selectedSample],
                })}
              </p>
            )}
          </div>

          {error && (
            <div
              role="alert"
              aria-live="assertive"
              className="flex flex-col gap-3 rounded-xl border border-[var(--danger)] bg-[var(--danger-soft)] p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex items-start gap-2.5 text-sm font-semibold leading-snug text-[var(--danger-ink)]">
                <AlertCircle
                  aria-hidden="true"
                  className="mt-0.5 h-5 w-5 shrink-0"
                />
                <span className="break-words">{error}</span>
              </div>
              <button
                type="button"
                onClick={onRetry}
                disabled={isAuditing}
                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[12px] bg-[var(--danger)] px-4 py-2 text-center text-sm font-semibold leading-snug text-white transition-opacity hover:opacity-90 disabled:opacity-60"
              >
                <RotateCcw aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>{t.errors.tryAgain}</span>
              </button>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={onSubmit}
              disabled={isAuditing || isPreparingImage || isBurningCovers}
              className="btn-luxury btn-luxury-primary inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[12px] bg-[var(--primary)] px-6 py-3 text-center text-base font-bold leading-snug text-[#14110A] disabled:cursor-not-allowed disabled:border disabled:border-[#4A4336] disabled:bg-[#2B2720] disabled:text-[#A9966E] sm:w-auto"
            >
              {isAuditing ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    className="h-5 w-5 shrink-0 animate-spin"
                  />
                  <span>{t.input.auditingButton}</span>
                </>
              ) : (
                <>
                  <span>{t.input.auditButton}</span>
                  <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
                </>
              )}
            </button>

            {isAuditing && (
              <div
                aria-live="polite"
                className="text-sm leading-snug text-[var(--ink-muted)]"
              >
                <p className="font-semibold text-[var(--ink)]">
                  {t.input.loadingText}
                </p>
                <p className="text-[13px]">{t.input.loadingNote}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="sheet-surface rounded-[20px] border border-[var(--border)] p-5 lg:p-8">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="font-display card-title text-[var(--ink)]">
            {t.input.samplesHeading}
          </h2>
          <p className="text-[13px] leading-relaxed text-[var(--ink-muted)]">
            {t.input.samplesSubheading}
          </p>
        </div>

        <div className="mt-5 grid grid-cols-1 items-stretch gap-3 sm:grid-cols-3">
          {SAMPLE_ORDER.map((key) => {
            const isSelected = selectedSample === key;
            const [sampleLender, sampleAmount] =
              t.input.sampleShort[key].split(" · ");
            return (
              <button
                key={key}
                type="button"
                disabled={isAuditing || !samples}
                onClick={() => onSelectSample(key)}
                className={`flex h-full min-h-16 w-full cursor-pointer items-center justify-between gap-3 rounded-[12px] border p-5 text-left disabled:cursor-not-allowed disabled:opacity-60 ${
                  isSelected
                    ? "border-[#D9BF8C] bg-[#2B2518] text-white"
                    : "sample-card-luxury border-[var(--border-strong)]/65 bg-[#222225] text-[var(--ink)]"
                }`}
              >
                <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <span className="break-words text-base font-semibold leading-snug">
                    {t.input.sampleLabels[key]}
                  </span>
                  <span className="break-words text-sm leading-snug text-[var(--ink-muted)]">
                    {sampleLender}
                  </span>
                  {sampleAmount && (
                    <span className="tabular-nums break-words text-sm font-semibold leading-snug text-[#E8D3A8]">
                      {sampleAmount}
                    </span>
                  )}
                </span>
                {isSelected ? (
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#D9BF8C]/80 bg-[#D9BF8C]/15 text-[#E8D3A8]">
                    <Check aria-hidden="true" className="h-3.5 w-3.5" />
                  </span>
                ) : (
                  <ChevronRight
                    aria-hidden="true"
                    className="h-5 w-5 shrink-0 text-[var(--primary)] opacity-75"
                  />
                )}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
