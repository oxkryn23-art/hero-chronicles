/**
 * Uploaded profile photos — server-side validation.
 *
 * There is no image library in this project's dependencies, so the CLIENT does
 * the crop + resize (canvas → a square, re-encoded) and the server verifies
 * what actually arrived. "Trust the client to send the right size" would be a
 * hole: a crafted request could otherwise store a 10000x10000 file, or a .exe
 * renamed to .png. So this module reads the raw bytes and checks:
 *
 *   1. MAGIC BYTES — what the file really is, never a client-sent mime label.
 *   2. REAL PIXEL DIMENSIONS — parsed out of the format's own header.
 *   3. BYTE SIZE — a hard cap before any of the above.
 *
 * Dimensions are read straight from the header of each format (no decoding, no
 * dependency):
 *   PNG  — IHDR is always the first chunk: width/height are big-endian u32 at
 *          byte offsets 16 and 20.
 *   JPEG — walk the segment markers to the first SOFn frame header; height and
 *          width are big-endian u16 at +5 and +7 within it.
 *   WebP — the VP8/VP8L/VP8X sub-formats each store size differently; all three
 *          are handled below.
 */

import { RunError, type AvatarConfig } from "./types";

export type AvatarType = "png" | "jpeg" | "webp";

/**
 * Where an account's uploaded photo is served (GET /api/avatars/:file), or
 * null when it has none - the client then draws a stand-in picked from the
 * account's id (web/src/lib/social/socialArt.ts). The ONE place the URL is
 * built: the account, a public profile and every social list read it.
 */
export function avatarUrlOf(account: { avatarFile?: string } | null | undefined): string | null {
  return account?.avatarFile ? `/api/avatars/${account.avatarFile}` : null;
}

export interface AvatarInfo {
  type: AvatarType;
  width: number;
  height: number;
}

/** What the bytes actually are, by magic number. Null = not an image we accept. */
export function detectType(bytes: Uint8Array): AvatarType | null {
  const b = (i: number) => bytes[i] ?? -1;
  if (bytes.length >= 8
    && b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47
    && b(4) === 0x0d && b(5) === 0x0a && b(6) === 0x1a && b(7) === 0x0a) return "png";
  if (bytes.length >= 3 && b(0) === 0xff && b(1) === 0xd8 && b(2) === 0xff) return "jpeg";
  if (bytes.length >= 12
    && b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 // "RIFF"
    && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return "webp"; // "WEBP"
  return null;
}

/** Byte at `i`, or 0 past the end — keeps every header read total. */
function at(b: Uint8Array, i: number): number {
  return b[i] ?? 0;
}
function u16be(b: Uint8Array, i: number): number {
  return (at(b, i) << 8) | at(b, i + 1);
}
function u32be(b: Uint8Array, i: number): number {
  return ((at(b, i) << 24) >>> 0) + (at(b, i + 1) << 16) + (at(b, i + 2) << 8) + at(b, i + 3);
}
function u24le(b: Uint8Array, i: number): number {
  return at(b, i) | (at(b, i + 1) << 8) | (at(b, i + 2) << 16);
}

/** Pixel dimensions straight out of the header, or null if it can't be read. */
export function readDimensions(bytes: Uint8Array, type: AvatarType): { width: number; height: number } | null {
  if (type === "png") {
    // IHDR is mandatory and always first: 8-byte signature, 4-byte length,
    // 4-byte "IHDR", then width/height.
    if (bytes.length < 24) return null;
    return { width: u32be(bytes, 16), height: u32be(bytes, 20) };
  }

  if (type === "jpeg") {
    // Walk segments from after the SOI until a start-of-frame marker.
    let i = 2;
    while (i + 9 < bytes.length) {
      if (at(bytes, i) !== 0xff) { i++; continue; } // resync on padding
      const marker = at(bytes, i + 1);
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      const len = u16be(bytes, i + 2);
      if (len < 2) return null;
      // SOF0..SOF15, minus the DHT/JPG/DAC markers that share the range.
      const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSof) return { height: u16be(bytes, i + 5), width: u16be(bytes, i + 7) };
      i += 2 + len;
    }
    return null;
  }

  // WebP: "RIFF" size "WEBP" then a chunk fourcc at 12.
  if (bytes.length < 30) return null;
  const fourcc = String.fromCharCode(at(bytes, 12), at(bytes, 13), at(bytes, 14), at(bytes, 15));
  if (fourcc === "VP8 ") {
    // Lossy: 3-byte frame tag + 3-byte sync code, then 14-bit little-endian
    // width at 26 and height at 28 (the top 2 bits of each are a scale field).
    return {
      width: (at(bytes, 26) | (at(bytes, 27) << 8)) & 0x3fff,
      height: (at(bytes, 28) | (at(bytes, 29) << 8)) & 0x3fff,
    };
  }
  if (fourcc === "VP8L") {
    // Lossless: 1 signature byte (0x2f), then 14 bits width-1, 14 bits height-1,
    // packed little-endian starting at byte 21.
    const bits = (at(bytes, 21) | (at(bytes, 22) << 8) | (at(bytes, 23) << 16) | (at(bytes, 24) << 24)) >>> 0;
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (fourcc === "VP8X") {
    // Extended: 24-bit little-endian canvas width-1 / height-1 at 24 / 27.
    return { width: u24le(bytes, 24) + 1, height: u24le(bytes, 27) + 1 };
  }
  return null;
}

/**
 * Validate an uploaded avatar. Throws a `RunError` the routes turn into a 400.
 * The size check is EXACT (`config.size` square): the client is told to send
 * that, so anything else means the upload didn't go through the intended path.
 */
export function validateAvatar(bytes: Uint8Array, config: AvatarConfig): AvatarInfo {
  if (bytes.length === 0) throw new RunError("AVATAR_BAD_FORMAT", "empty upload");
  if (bytes.length > config.maxBytes) {
    throw new RunError("AVATAR_TOO_LARGE", `image too large (max ${Math.round(config.maxBytes / 1024)} KB)`);
  }

  const type = detectType(bytes);
  if (!type || !config.allowedTypes.includes(type)) {
    throw new RunError("AVATAR_BAD_FORMAT", `unsupported image type (allowed: ${config.allowedTypes.join(", ")})`);
  }

  const dims = readDimensions(bytes, type);
  if (!dims || dims.width <= 0 || dims.height <= 0) {
    throw new RunError("AVATAR_BAD_FORMAT", "could not read image dimensions");
  }
  if (dims.width !== config.size || dims.height !== config.size) {
    throw new RunError("AVATAR_BAD_SIZE", `image must be exactly ${config.size}x${config.size} (got ${dims.width}x${dims.height})`);
  }

  return { type, width: dims.width, height: dims.height };
}

/** File extension for a validated type. */
export function extensionFor(type: AvatarType): string {
  return type === "jpeg" ? "jpg" : type;
}

/**
 * Decode a `data:` URL into raw bytes. Returns null if it isn't one — the route
 * rejects that rather than guessing. Kept here (not in the route) so it's unit
 * testable alongside the validator it feeds.
 */
export function decodeDataUrl(dataUrl: string): Uint8Array | null {
  const m = /^data:([a-z0-9/+.-]+);base64,(.*)$/i.exec(dataUrl.trim());
  const b64 = m?.[2];
  if (b64 === undefined) return null;
  try {
    return new Uint8Array(Buffer.from(b64, "base64"));
  } catch {
    return null;
  }
}
