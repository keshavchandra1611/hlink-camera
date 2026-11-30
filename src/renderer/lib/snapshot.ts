// Helpers for the "Pictures" tab: the capture interval, the timestamp text, and drawing a picture with its timestamp.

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

/** Draws the JPEG on the canvas (full size unless maxWidth is given) and burns the timestamp into the bottom-left corner. */
export async function drawStamped(canvas: HTMLCanvasElement, jpeg: Uint8Array | Blob, text: string, opts: { maxWidth?: number } = {}): Promise<void> {
  const blob = jpeg instanceof Blob ? jpeg : new Blob([jpeg as unknown as BlobPart], { type: 'image/jpeg' });
  // With maxWidth the picture is shrunk while it is decoded, so a grid of 100 tiles stays small in memory.
  const bitmap = await createImageBitmap(blob, opts.maxWidth ? { resizeWidth: opts.maxWidth, resizeQuality: 'medium' } : undefined);
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const size = Math.max(14, Math.round(canvas.height / 24));
  const pad = Math.round(size * 0.4);
  ctx.font = `600 ${size}px "Reddit Sans", system-ui, sans-serif`;
  ctx.textBaseline = 'top';
  const boxW = Math.ceil(ctx.measureText(text).width) + pad * 2;
  const boxH = size + pad * 2;
  const y = canvas.height - boxH - pad;
  ctx.fillStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.fillRect(pad, y, boxW, boxH);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, pad * 2, y + pad);
}
