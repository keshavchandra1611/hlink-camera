// Helpers for the picture views: the capture interval, the time text shown next to a picture, and drawing a picture.

/** One picture is requested every 3 seconds while capturing is on. */
export const SNAPSHOT_INTERVAL_MS = 3000;

/** Local time as "2026-11-30 17:05:12". */
export function formatStamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** Milliseconds to wait before the next request so pictures stay 3 s apart even when one request is slow. */
export function nextDelay(startedAt: number, now: number, interval = SNAPSHOT_INTERVAL_MS): number {
  return Math.max(0, interval - (now - startedAt));
}

/** Draws the JPEG on the canvas as the camera sent it (full size unless maxWidth is given). Nothing is added to the picture. */
export async function drawPicture(canvas: HTMLCanvasElement, jpeg: Uint8Array | Blob, opts: { maxWidth?: number } = {}): Promise<void> {
  const blob = jpeg instanceof Blob ? jpeg : new Blob([jpeg as unknown as BlobPart], { type: 'image/jpeg' });
  // With maxWidth the picture is shrunk while it is decoded, so a grid of 100 tiles stays small in memory.
  const bitmap = await createImageBitmap(blob, opts.maxWidth ? { resizeWidth: opts.maxWidth, resizeQuality: 'medium' } : undefined);
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
}
