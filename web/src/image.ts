import { LIMITS } from '../../shared/types';

export interface PreparedPhoto {
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (webp) => {
        // Older Safari can't write WebP and silently returns PNG; use JPEG there.
        if (webp && webp.type === 'image/webp') return resolve(webp);
        canvas.toBlob((jpg) => (jpg ? resolve(jpg) : reject(new Error('encode failed'))), 'image/jpeg', quality);
      },
      'image/webp',
      quality,
    );
  });
}

function draw(source: ImageBitmap, maxEdge: number): HTMLCanvasElement {
  const scale = Math.min(1, maxEdge / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/**
 * Shrinks a phone photo (often 4–8 MB) to about 100–250 KB before upload,
 * and makes a small thumbnail for the list. Phone rotation is respected.
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const fullCanvas = draw(bitmap, LIMITS.fullMaxEdge);
    // About 100–250 KB, so the free 1 GB of storage holds several thousand photos.
    let full = await encode(fullCanvas, 0.78);
    if (full.size > 400 * 1024) full = await encode(fullCanvas, 0.62);
    if (full.size > LIMITS.fullMaxBytes) full = await encode(fullCanvas, 0.45);
    const thumb = await encode(draw(bitmap, LIMITS.thumbMaxEdge), 0.75);
    return { full, thumb, width: fullCanvas.width, height: fullCanvas.height };
  } finally {
    bitmap.close();
  }
}

export const looksLikeImage = (f: File) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name);
