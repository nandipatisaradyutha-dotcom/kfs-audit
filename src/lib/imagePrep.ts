/**
 * Browser-side image resizing and permanent cover burning before upload.
 * Shrinks photos so the longest side is at most 1600 px and encodes as JPEG quality 0.82.
 */

export const MAX_IMAGE_SIDE = 1600;
export const JPEG_QUALITY = 0.82;

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Normalized cover rectangle in [0, 1] image coordinates. */
export interface CoverRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PreparedImage {
  /** Final JPEG blob to upload (with any black covers permanently burned in). */
  blob: Blob;
  /** Resized clean JPEG blob without covers, used for live redraw & undo/clear. */
  cleanBlob: Blob;
  previewUrl: string;
  originalName: string;
  width: number;
  height: number;
  sizeBytes: number;
  coverCount: number;
  /** Normalized cover rectangles permanently burned into `blob`. */
  covers: CoverRect[];
}

/**
 * Returns a PreparedImage updated with the burned blob and exact covers burned into it.
 */
export function applyBurnedCovers(
  base: PreparedImage,
  burnedBlob: Blob,
  burnedCovers: ReadonlyArray<CoverRect>,
): PreparedImage {
  const nextCovers = burnedCovers.map((rect) => ({ ...rect }));
  return {
    ...base,
    blob: burnedBlob,
    sizeBytes: burnedBlob.size,
    coverCount: nextCovers.length,
    covers: nextCovers,
  };
}

/**
 * Resolves the displayed covers and error flag after burning completes or fails.
 * On failure, rolls back to the last covers that were actually burned into the blob.
 */
export function resolveCoverBurnOutcome(options: {
  succeeded: boolean;
  attemptedCovers: ReadonlyArray<CoverRect>;
  lastBurnedCovers: ReadonlyArray<CoverRect>;
}): {
  covers: CoverRect[];
  showError: boolean;
} {
  if (options.succeeded) {
    return {
      covers: options.attemptedCovers.map((rect) => ({ ...rect })),
      showError: false,
    };
  }
  return {
    covers: options.lastBurnedCovers.map((rect) => ({ ...rect })),
    showError: true,
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Pure helper to calculate resized dimensions keeping aspect ratio (never upscales).
 */
export function computeResizedDimensions(
  width: number,
  height: number,
  maxSide = MAX_IMAGE_SIDE,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) {
    throw new RangeError("Image dimensions must be positive");
  }
  const longest = Math.max(width, height);
  if (longest <= maxSide) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Converts two normalized drag points into a clamped CoverRect.
 * Returns null if the drag was too tiny to be intentional.
 */
export function normalizeCoverRect(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  minSize = 0.015,
): CoverRect | null {
  const x1 = clamp01(startX);
  const y1 = clamp01(startY);
  const x2 = clamp01(endX);
  const y2 = clamp01(endY);

  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  const width = Math.abs(x2 - x1);
  const height = Math.abs(y2 - y1);

  if (width < minSize || height < minSize) {
    return null;
  }

  return { x, y, width, height };
}

/**
 * Moves a CoverRect by (dx, dy) while keeping it fully inside [0, 1].
 */
export function moveCoverRect(
  rect: CoverRect,
  dx: number,
  dy: number,
): CoverRect {
  const maxX = Math.max(0, 1 - rect.width);
  const maxY = Math.max(0, 1 - rect.height);
  return {
    ...rect,
    x: Math.min(maxX, Math.max(0, rect.x + dx)),
    y: Math.min(maxY, Math.max(0, rect.y + dy)),
  };
}

/**
 * Resizes a CoverRect by (dw, dh) while enforcing a minimum size and [0, 1] bounds.
 */
export function resizeCoverRect(
  rect: CoverRect,
  dw: number,
  dh: number,
  minSize = 0.03,
): CoverRect {
  const maxWidth = 1 - rect.x;
  const maxHeight = 1 - rect.y;
  return {
    ...rect,
    width: Math.min(maxWidth, Math.max(minSize, rect.width + dw)),
    height: Math.min(maxHeight, Math.max(minSize, rect.height + dh)),
  };
}

export function isAllowedImageFile(file: Pick<File, "type">): boolean {
  return ALLOWED_TYPES.has(file.type);
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode image"));
    img.src = src;
  });
}

function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Could not encode JPEG"));
          return;
        }
        resolve(blob);
      },
      "image/jpeg",
      quality,
    );
  });
}

/**
 * Paints solid black rectangles permanently onto the resized clean image
 * and returns a new JPEG blob at quality 0.82.
 */
export async function burnCoversIntoBlob(
  cleanBlob: Blob,
  covers: CoverRect[],
  width: number,
  height: number,
  quality = JPEG_QUALITY,
): Promise<Blob> {
  if (covers.length === 0) {
    return cleanBlob;
  }

  const cleanUrl = URL.createObjectURL(cleanBlob);
  try {
    const img = await loadImageElement(cleanUrl);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("CANVAS_UNAVAILABLE");
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    ctx.fillStyle = "#000000";
    for (const rect of covers) {
      const rx = Math.floor(rect.x * width);
      const ry = Math.floor(rect.y * height);
      const rw = Math.ceil(rect.width * width);
      const rh = Math.ceil(rect.height * height);
      ctx.fillRect(rx, ry, rw, rh);
    }

    return await canvasToJpegBlob(canvas, quality);
  } finally {
    URL.revokeObjectURL(cleanUrl);
  }
}

export async function prepareImageForUpload(file: File): Promise<PreparedImage> {
  if (!isAllowedImageFile(file)) {
    throw new Error("UNSUPPORTED_TYPE");
  }

  const sourceUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(sourceUrl);
    const target = computeResizedDimensions(
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
      MAX_IMAGE_SIDE,
    );

    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("CANVAS_UNAVAILABLE");
    }

    // Paint white backdrop before drawing PNG/WebP transparency so JPEG looks crisp
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, target.width, target.height);
    ctx.drawImage(img, 0, 0, target.width, target.height);

    const blob = await canvasToJpegBlob(canvas, JPEG_QUALITY);
    const previewUrl = URL.createObjectURL(blob);

    return {
      blob,
      cleanBlob: blob,
      previewUrl,
      originalName: file.name,
      width: target.width,
      height: target.height,
      sizeBytes: blob.size,
      coverCount: 0,
      covers: [],
    };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}
