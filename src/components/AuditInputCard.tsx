import { useRef, useState, type DragEvent } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileText,
  ImagePlus,
  Loader2,
  RotateCcw,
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
import { GuillocheBand } from "./GuillocheBand.tsx";
import { PhotoCoverCanvas } from "./PhotoCoverCanvas.tsx";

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
        className="soft-surface flex flex-col gap-3 rounded-2xl border border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-link)]">
            <FileText aria-hidden="true" className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--ink-muted)]">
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
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-subtle)] px-4 py-2 text-center text-sm font-semibold leading-snug text-[var(--ink)] transition-colors hover:bg-[var(--primary-soft)] sm:w-auto sm:shrink-0"
        >
          <RotateCcw aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{t.input.checkAnotherButton}</span>
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="sheet-surface overflow-hidden rounded-2xl border border-[var(--border)]">
        <GuillocheBand tone="violet" />

        <div className="space-y-6 p-4 sm:p-6">
          <div>
            <h2 className="break-words text-lg font-bold text-[var(--ink)]">
              {t.input.photoHeading}
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[var(--ink-muted)]">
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
                const file = e.target.files?.[0];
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
              className={`mt-3 rounded-xl border-2 border-dashed p-4 transition-colors sm:p-5 ${
                isDragging
                  ? "border-[var(--primary)] bg-[var(--primary-soft)]"
                  : uploadErrorKey
                    ? "border-[var(--danger)] bg-[var(--danger-soft)]"
                    : "border-[var(--border-strong)] bg-[var(--surface-subtle)]"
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
                          className="h-4 w-4 shrink-0 text-[var(--primary-link)]"
                        />
                        <span className="break-all">
                          {preparedImage.originalName}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                        {t.input.photoReady}
                      </p>
                      <p className="tabular-nums text-xs text-[var(--ink-muted)]">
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
                        type="button"
                        disabled={isAuditing || isBurningCovers}
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-11 cursor-pointer rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-2 text-sm font-semibold leading-snug text-[var(--ink)] transition-colors hover:bg-[var(--primary-soft)] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {t.input.replacePhoto}
                      </button>
                      <button
                        type="button"
                        disabled={isAuditing || isBurningCovers}
                        onClick={handleRemoveImage}
                        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-semibold leading-snug text-[var(--ink)] transition-colors hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-60"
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
                  />
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3 py-3 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-link)]">
                    <ImagePlus aria-hidden="true" className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-semibold leading-snug text-[var(--ink)]">
                    {isDragging ? t.input.dragActive : t.input.dragPrompt}
                  </p>
                  <button
                    type="button"
                    disabled={isAuditing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-11 max-w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[var(--primary)] bg-[var(--surface)] px-5 py-2.5 text-center text-sm font-semibold leading-snug text-[var(--primary-link)] transition-colors hover:bg-[var(--primary-soft)] disabled:cursor-not-allowed disabled:opacity-60"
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

            <p className="mt-3 text-xs leading-relaxed text-[var(--ink-muted)]">
              {t.input.photoPrivacyWarning}
            </p>
          </div>

          <div className="flex items-center gap-3" aria-hidden="true">
            <div className="h-px flex-1 bg-[var(--border)]" />
            <span className="text-center text-xs font-semibold text-[var(--ink-muted)]">
              {t.input.orDivider}
            </span>
            <div className="h-px flex-1 bg-[var(--border)]" />
          </div>

          <div>
            <label
              htmlFor="kfs-text-input"
              className="block text-sm font-semibold text-[var(--ink)]"
            >
              {t.input.textLabel}
            </label>
            <textarea
              id="kfs-text-input"
              rows={5}
              value={text}
              onChange={(e) => onTextChange(e.target.value)}
              disabled={isAuditing}
              placeholder={t.input.textPlaceholder}
              className="mt-2 block w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5 text-sm leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:border-[var(--primary)] focus:bg-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-60"
            />
            {selectedSample && (
              <p className="mt-2 break-words text-xs font-semibold leading-relaxed text-[var(--primary-link)]">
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
                className="inline-flex min-h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[var(--danger)] px-4 py-2 text-center text-sm font-semibold leading-snug text-white transition-opacity hover:opacity-90 disabled:opacity-60"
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
              className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-6 py-3 text-center text-base font-bold leading-snug text-white transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-65 sm:w-auto"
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
                <p className="text-xs">{t.input.loadingNote}</p>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--border)] bg-[var(--marigold-soft)] p-4 sm:p-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <h2 className="text-base font-bold text-[var(--ink)]">
            {t.input.samplesHeading}
          </h2>
          <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
            {t.input.samplesSubheading}
          </p>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {SAMPLE_ORDER.map((key) => {
            const isSelected = selectedSample === key;
            return (
              <button
                key={key}
                type="button"
                disabled={isAuditing || !samples}
                onClick={() => onSelectSample(key)}
                className={`flex min-h-14 w-full cursor-pointer flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  isSelected
                    ? "border-[#241B4B] bg-[var(--marigold)] text-[#241B4B]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-subtle)]"
                }`}
              >
                <span className="break-words text-sm font-bold leading-snug">
                  {t.input.sampleLabels[key]}
                </span>
                <span
                  className={`tabular-nums break-words text-xs leading-snug ${
                    isSelected ? "text-[#241B4B]" : "text-[var(--ink-muted)]"
                  }`}
                >
                  {t.input.sampleShort[key]}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
