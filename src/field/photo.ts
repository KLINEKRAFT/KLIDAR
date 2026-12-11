// Phone photos for a find. Redrawing through a canvas drops the EXIF block,
// so the camera's GPS tag and device details never reach storage.
export const MAX_SIDE = 2048;
export const QUALITY = 0.85;

export function fitSize(w: number, h: number, max = MAX_SIDE): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

export interface Resized { blob: Blob; width: number; height: number }

/** Scale a photo to fit MAX_SIDE and re-encode it as JPEG without metadata. Returns null if the phone cannot read it. */
export async function resizePhoto(file: Blob): Promise<Resized | null> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const { width, height } = fitSize(bmp.width, bmp.height);
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, width, height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', QUALITY));
    return blob ? { blob, width, height } : null;
  } catch {
    return null;
  }
}
