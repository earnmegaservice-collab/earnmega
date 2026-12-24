// Client-side image compression for fast mobile photo uploads (WebP with JPEG fallback).

export interface CompressedImage {
  blob: Blob;
  ext: 'webp' | 'jpg';
  mime: 'image/webp' | 'image/jpeg';
}

function loadBitmapOrImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file)
      .then((bitmap) => ({
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      }))
      .catch(() => loadViaHtmlImage(file));
  }
  return loadViaHtmlImage(file);
}

function loadViaHtmlImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; cleanup: () => void }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read image file.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

export async function compressImageFile(
  file: File | Blob,
  opts: { maxDim?: number; quality?: number } = {}
): Promise<CompressedImage> {
  const maxDim = opts.maxDim ?? 1280;
  const quality = opts.quality ?? 0.82;

  const { source, width, height, cleanup } = await loadBitmapOrImage(file);
  try {
    const scale = Math.min(1, maxDim / Math.max(width || 1, height || 1));
    const targetW = Math.max(1, Math.round((width || 1) * scale));
    const targetH = Math.max(1, Math.round((height || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported.');

    ctx.drawImage(source, 0, 0, targetW, targetH);

    // Prefer WebP; fall back cleanly to JPEG on browsers that encode WebP as PNG
    const webp = await canvasToBlob(canvas, 'image/webp', quality);
    if (webp && webp.type === 'image/webp') {
      return { blob: webp, ext: 'webp', mime: 'image/webp' };
    }
    const jpeg = await canvasToBlob(canvas, 'image/jpeg', Math.min(0.9, quality + 0.02));
    if (jpeg) {
      return { blob: jpeg, ext: 'jpg', mime: 'image/jpeg' };
    }
    throw new Error('Could not compress image.');
  } finally {
    cleanup();
  }
}

/** Compress a live video frame (drawn onto a canvas) to a compact base64 data URL for private verification storage. */
export function canvasToCompressedDataUrl(
  sourceCanvas: HTMLCanvasElement,
  maxDim = 480,
  quality = 0.72
): string {
  const scale = Math.min(1, maxDim / Math.max(sourceCanvas.width || 1, sourceCanvas.height || 1));
  const targetW = Math.max(1, Math.round((sourceCanvas.width || 1) * scale));
  const targetH = Math.max(1, Math.round((sourceCanvas.height || 1) * scale));

  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);

  const webp = out.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp;base64,')) return webp;
  return out.toDataURL('image/jpeg', quality);
}

export async function fileToCompressedDataUrl(file: File | Blob, maxDim = 640, quality = 0.76): Promise<string> {
  const compressed = await compressImageFile(file, { maxDim, quality });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('Could not read compressed image.'));
    reader.readAsDataURL(compressed.blob);
  });
}
