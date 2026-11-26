/**
 * The lossless WebP beside a packed sheet, a mask or a large UI picture (tools/sprite_webp/make_webp.py)
 * is fetched only where it is the same picture (sheetFormat.ts): these check that every one the lists
 * name is there, is lossless, and was made from the PNG on disk today, and that the URLs follow.
 */
import { afterEach, describe, expect, it } from "vitest";
import { HAS_PACKED_PNG } from "./test/pipelineSources";
import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { resolve } from "node:path";
import manifest from "../../public/sprites/packed/manifest.json";
import WEBP from "../../public/sprites/packed/webp.json";
import { _setWebpDecodes, _UI_WEBP, packedFile, uiPicture } from "./sheetFormat";
import { maskUrlForSheet, sheetUrl } from "./heroAnims";

const PUBLIC = resolve(__dirname, "../../public");
const PACKED = resolve(PUBLIC, "sprites/packed");
const MAN = manifest as unknown as Record<string, { sha?: string; mask?: string; maskSha?: string }>;
const MADE_FROM = WEBP as Record<string, string>;
const RERUN = "python tools/sprite_webp/make_webp.py writes them again";

/** repack_sheets.py sheet_fingerprint, again: sha256(size + first and last 128 KiB)[:16]. */
function fingerprint(path: string): string {
  const size = statSync(path).size;
  const n = Math.min(128 * 1024, size);
  const head = Buffer.alloc(n), tail = Buffer.alloc(n);
  const fd = openSync(path, "r");
  try { readSync(fd, head, 0, n, 0); readSync(fd, tail, 0, n, size - n); } finally { closeSync(fd); }
  return createHash("sha256").update(String(size)).update(head).update(tail).digest("hex").slice(0, 16);
}

/** A WebP file's first chunk after RIFF/WEBP: "VP8L" is lossless (a VP8X header may come first). */
function isLossless(path: string): boolean {
  const b = Buffer.alloc(64);
  const fd = openSync(path, "r");
  try { readSync(fd, b, 0, 64, 0); } finally { closeSync(fd); }
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WEBP") return false;
  const first = b.toString("ascii", 12, 16);
  if (first === "VP8L") return true;
  // VP8X (10 bytes of flags and size) then the image's own chunk; an ALPH chunk only goes with lossy VP8
  return first === "VP8X" && b.toString("ascii", 30, 34) === "VP8L";
}

afterEach(() => _setWebpDecodes(false));

describe("the packed sheets' WebP", () => {
  const sheets = Object.entries(MAN).filter(([k, e]) => !k.startsWith("_") && e && typeof e === "object");

  it("every sheet and every mask has one, made from the PNG the manifest stamps", () => {
    const wrong: string[] = [];
    for (const [key, e] of sheets) {
      const pairs: [string, string | undefined][] = [[`${key}.png`, e.sha]];
      if (e.mask) pairs.push([e.mask, e.maskSha]);
      for (const [png, sha] of pairs) {
        if (MADE_FROM[png] !== sha) wrong.push(`${png}: made from ${MADE_FROM[png] ?? "nothing"}, the manifest stamps ${sha}`);
        else if (!existsSync(resolve(PACKED, png.replace(/\.png$/, ".webp")))) wrong.push(`${png}: no .webp`);
      }
    }
    expect(wrong, RERUN).toEqual([]);
  });

  it.skipIf(!HAS_PACKED_PNG)("each is lossless and smaller than its PNG", () => {
    const wrong: string[] = [];
    for (const png of Object.keys(MADE_FROM)) {
      const webp = resolve(PACKED, png.replace(/\.png$/, ".webp"));
      if (!isLossless(webp)) wrong.push(`${png}: not lossless`);
      else if (statSync(webp).size >= statSync(resolve(PACKED, png)).size) wrong.push(`${png}: not smaller`);
    }
    expect(wrong).toEqual([]);
  });

  it("a sheet comes as WebP where the browser decodes it, else as PNG; its cache-bust stays", () => {
    expect(sheetUrl("gargoyle", "idle", "front")).toMatch(/\/gargoyle_front_idle\.png\?v=/);
    _setWebpDecodes(true);
    expect(sheetUrl("gargoyle", "idle", "front")).toMatch(/\/gargoyle_front_idle\.webp\?v=/);
    const masked = Object.keys(MAN).find((k) => MAN[k]?.mask)!;
    expect(maskUrlForSheet(masked)).toMatch(/\.webp\?v=/);
  });

  it("a WebP made from another PNG than the manifest's is never used", () => {
    _setWebpDecodes(true);
    expect(packedFile("gargoyle_front_idle.png", MAN.gargoyle_front_idle?.sha)).toBe("gargoyle_front_idle.webp");
    expect(packedFile("gargoyle_front_idle.png", "0000000000000000")).toBe("gargoyle_front_idle.png");
    expect(packedFile("gargoyle_front_idle.png", undefined)).toBe("gargoyle_front_idle.png");
    expect(packedFile("not_a_sheet.png", "0000000000000000")).toBe("not_a_sheet.png");
  });
});

describe("the large UI pictures' WebP", () => {
  it("each is there, lossless, smaller, and made from the PNG on disk", () => {
    expect(Object.keys(_UI_WEBP).length).toBeGreaterThanOrEqual(12);
    const wrong: string[] = [];
    for (const [path, sha] of Object.entries(_UI_WEBP)) {
      const png = resolve(PUBLIC, path.slice(1));
      const webp = png.replace(/\.png$/, ".webp");
      if (fingerprint(png) !== sha) wrong.push(`${path}: the PNG changed since`);
      else if (!existsSync(webp) || !isLossless(webp)) wrong.push(`${path}: no lossless .webp`);
      else if (statSync(webp).size >= statSync(png).size) wrong.push(`${path}: not smaller`);
    }
    expect(wrong, RERUN).toEqual([]);
  });

  it("every <img> of one decodes off the frame (decoding=\"async\"): a WebP decodes slower than its PNG", () => {
    const lib = resolve(__dirname);
    const files = ["Adventure.svelte", "ChestReward.svelte", "ChestScene.svelte", "UnitStats.svelte", "Window.svelte", "Summon.svelte", "DropInfo.svelte"];
    const bare: string[] = [];
    for (const f of files) {
      const src = readFileSync(resolve(lib, f), "utf8");
      // each <img ...> whose src is a listed picture: through uiPicture, or a variable holding one
      for (const m of src.matchAll(/<img\b[^>]*>/g)) {
        if (/uiPicture\(|premiumScrollSrc|pullScrollSrc|v\.bg/.test(m[0]) && !/decoding="async"/.test(m[0])) bare.push(`${f}: ${m[0].slice(0, 80)}`);
      }
    }
    expect(bare).toEqual([]);
  });

  it("a listed picture swaps, its query kept; anything else, or a browser without WebP, keeps its URL", () => {
    expect(uiPicture("/chest/chestkaOpen.png")).toBe("/chest/chestkaOpen.png");
    _setWebpDecodes(true);
    expect(uiPicture("/chest/chestkaOpen.png")).toBe("/chest/chestkaOpen.webp");
    expect(uiPicture("/ui/nelychbo2/unitinfo-bg.png?v=3")).toBe("/ui/nelychbo2/unitinfo-bg.webp?v=3");
    expect(uiPicture("/hud/profile.png")).toBe("/hud/profile.png");
  });
});
