import { describe, expect, it } from "vitest";

import { DEFAULT_CONFIG } from "../../src/game/config";
import { decodeDataUrl, detectType, readDimensions, validateAvatar, extensionFor } from "../../src/game/avatar";
import { RunError } from "../../src/game/types";

/** A minimal but REAL PNG header: 8-byte signature + an IHDR carrying w/h. */
function pngHeader(width: number, height: number): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(b.buffer);
  view.setUint32(8, 13); // IHDR length
  b.set([0x49, 0x48, 0x44, 0x52], 12); // "IHDR"
  view.setUint32(16, width);
  view.setUint32(20, height);
  return b;
}

/** A minimal JPEG: SOI, an APP0 segment to skip over, then a SOF0 with h/w. */
function jpegHeader(width: number, height: number): Uint8Array {
  const b: number[] = [0xff, 0xd8];
  b.push(0xff, 0xe0, 0x00, 0x04, 0x00, 0x00); // APP0, length 4 (2 payload bytes)
  b.push(0xff, 0xc0, 0x00, 0x11, 0x08);       // SOF0, length 17, precision 8
  b.push((height >> 8) & 0xff, height & 0xff);
  b.push((width >> 8) & 0xff, width & 0xff);
  while (b.length < 40) b.push(0);
  return new Uint8Array(b);
}

const SIZE = DEFAULT_CONFIG.avatar.size;

describe("avatar validation", () => {
  it("detects a PNG / JPEG by magic bytes, not by any client label", () => {
    expect(detectType(pngHeader(1, 1))).toBe("png");
    expect(detectType(jpegHeader(1, 1))).toBe("jpeg");
    expect(detectType(new Uint8Array([0x4d, 0x5a, 0x90, 0x00]))).toBeNull(); // an .exe
    expect(detectType(new Uint8Array())).toBeNull();
  });

  it("reads real PNG dimensions out of IHDR", () => {
    expect(readDimensions(pngHeader(256, 256), "png")).toEqual({ width: 256, height: 256 });
    expect(readDimensions(pngHeader(4000, 3000), "png")).toEqual({ width: 4000, height: 3000 });
  });

  it("reads real JPEG dimensions by walking to SOF0", () => {
    expect(readDimensions(jpegHeader(256, 256), "jpeg")).toEqual({ width: 256, height: 256 });
    expect(readDimensions(jpegHeader(640, 480), "jpeg")).toEqual({ width: 640, height: 480 });
  });

  it("accepts a correctly-sized square PNG", () => {
    expect(validateAvatar(pngHeader(SIZE, SIZE), DEFAULT_CONFIG.avatar))
      .toEqual({ type: "png", width: SIZE, height: SIZE });
  });

  it("rejects a huge image even though the client claims it's fine", () => {
    expect(() => validateAvatar(pngHeader(10000, 10000), DEFAULT_CONFIG.avatar))
      .toThrowError(expect.objectContaining({ code: "AVATAR_BAD_SIZE" }) as unknown as RunError);
  });

  it("rejects a non-square image", () => {
    expect(() => validateAvatar(pngHeader(SIZE, SIZE - 1), DEFAULT_CONFIG.avatar))
      .toThrowError(expect.objectContaining({ code: "AVATAR_BAD_SIZE" }) as unknown as RunError);
  });

  it("rejects a non-image payload (an exe renamed to .png can't get through)", () => {
    const exe = new Uint8Array(64);
    exe.set([0x4d, 0x5a, 0x90, 0x00], 0);
    expect(() => validateAvatar(exe, DEFAULT_CONFIG.avatar))
      .toThrowError(expect.objectContaining({ code: "AVATAR_BAD_FORMAT" }) as unknown as RunError);
  });

  it("rejects an oversized upload BEFORE looking at its contents", () => {
    const big = new Uint8Array(DEFAULT_CONFIG.avatar.maxBytes + 1);
    big.set(pngHeader(SIZE, SIZE), 0);
    expect(() => validateAvatar(big, DEFAULT_CONFIG.avatar))
      .toThrowError(expect.objectContaining({ code: "AVATAR_TOO_LARGE" }) as unknown as RunError);
  });

  it("rejects a type that isn't in the allow-list", () => {
    const cfg = { ...DEFAULT_CONFIG.avatar, allowedTypes: ["png"] as const };
    expect(() => validateAvatar(jpegHeader(SIZE, SIZE), { ...cfg, allowedTypes: [...cfg.allowedTypes] }))
      .toThrowError(expect.objectContaining({ code: "AVATAR_BAD_FORMAT" }) as unknown as RunError);
  });

  it("rejects an empty upload", () => {
    expect(() => validateAvatar(new Uint8Array(), DEFAULT_CONFIG.avatar))
      .toThrowError(expect.objectContaining({ code: "AVATAR_BAD_FORMAT" }) as unknown as RunError);
  });

  it("decodes a base64 data URL, and only a data URL", () => {
    const png = pngHeader(SIZE, SIZE);
    const url = `data:image/png;base64,${Buffer.from(png).toString("base64")}`;
    expect(decodeDataUrl(url)).toEqual(png);
    expect(decodeDataUrl("https://example.com/a.png")).toBeNull();
    expect(decodeDataUrl("data:image/png,notbase64")).toBeNull();
  });

  it("maps a validated type to a file extension", () => {
    expect(extensionFor("png")).toBe("png");
    expect(extensionFor("jpeg")).toBe("jpg");
    expect(extensionFor("webp")).toBe("webp");
  });
});
