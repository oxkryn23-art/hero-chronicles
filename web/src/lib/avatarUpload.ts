/**
 * Picking + preparing a profile photo, client side.
 *
 * The server has no image library, so the CROP and RESIZE happen here and the
 * server re-validates the result from the raw bytes (type by magic number, real
 * pixel dimensions out of the header, byte cap — see src/game/avatar.ts). That
 * split is deliberate: the client makes the file the right shape, the server
 * refuses anything that isn't, so a crafted request gains nothing.
 *
 * What "the right format and size" means here:
 *   - centre-cropped to a SQUARE (so a portrait/landscape photo isn't squashed)
 *   - scaled to exactly AVATAR_SIZE x AVATAR_SIZE
 *   - re-encoded as JPEG (much smaller than PNG for photos), quality stepped
 *     down until it fits MAX_BYTES
 * Re-encoding also strips EXIF — including GPS coordinates, which a phone photo
 * routinely carries and which nobody should be uploading to a game profile.
 */

/** Must match `config.avatar.size` on the server (which enforces it). */
export const AVATAR_SIZE = 256;
/** Must be <= `config.avatar.maxBytes` on the server. */
export const MAX_BYTES = 512 * 1024;
/** What the file picker offers. */
export const ACCEPT = "image/png,image/jpeg,image/webp";

/** Rough byte size of a base64 data URL, without decoding it. */
export function dataUrlBytes(dataUrl: string): number {
  const i = dataUrl.indexOf(",");
  if (i < 0) return 0;
  const b64 = dataUrl.slice(i + 1);
  const padding = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

/** The largest centred square that fits in a w x h image. */
export function squareCrop(w: number, h: number): { sx: number; sy: number; size: number } {
  const size = Math.min(w, h);
  return { sx: Math.round((w - size) / 2), sy: Math.round((h - size) / 2), size };
}

/**
 * Read a picked File into a square, size-capped JPEG data URL ready to upload.
 * Rejects with a human-readable message the caller can show as-is.
 */
export async function fileToAvatarDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("That file isn't an image.");

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(bitmapUrl);
    const { sx, sy, size } = squareCrop(img.naturalWidth, img.naturalHeight);
    if (size <= 0) throw new Error("That image looks empty.");

    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser wouldn't let us process that image.");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, sx, sy, size, size, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

    // Step the quality down until it fits. 0.4 still looks fine at 256px, and
    // in practice the first try is already well under the cap.
    for (const q of [0.9, 0.8, 0.7, 0.55, 0.4]) {
      const url = canvas.toDataURL("image/jpeg", q);
      if (dataUrlBytes(url) <= MAX_BYTES) return url;
    }
    throw new Error("That image is too large even after compressing — try a smaller one.");
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // NOT .decode() — it hangs indefinitely in this project's preview browser
    // (documented in SmokeBg.svelte); plain onload/onerror is reliable.
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't read that image."));
    img.src = src;
  });
}

/** Open the OS file picker and return the chosen file (or null if cancelled). */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ACCEPT;
    input.style.position = "fixed";
    input.style.left = "-9999px";
    document.body.appendChild(input);
    let done = false;
    const finish = (f: File | null) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(f);
    };
    input.onchange = () => finish(input.files?.[0] ?? null);
    // A cancelled picker fires no event in some browsers — resolve on the next
    // window focus so the caller never hangs waiting for a file that isn't coming.
    window.addEventListener("focus", () => setTimeout(() => finish(input.files?.[0] ?? null), 400), { once: true });
    input.click();
  });
}
