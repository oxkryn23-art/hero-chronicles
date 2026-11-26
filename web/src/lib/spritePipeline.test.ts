/**
 * SPRITE PIPELINE VALIDATION — the enforcement half of the sprite pipeline's
 * rules (tools/blender/README.md).
 *
 * The pipeline's steps 1-4 (facing test -> render -> pack -> repack) enforce
 * their own rules inside tools/repack_sheets.py. Step 5 — getting the packed
 * numbers into HERO_SHEETS — was a human retyping them, and on 20.8 that
 * silently shipped a config claiming 48 frames for sheets that had 72, which
 * broke every character's grid until it was caught by eye.
 *
 * These tests close that hole: they run in `npm test`, so a config that
 * disagrees with the sheets on disk cannot reach a commit unnoticed.
 *
 * The validators are pure functions over plain data so they can also be
 * pointed at deliberately-broken fixtures — a rule nobody has ever seen fail
 * is a rule nobody knows still works.
 */
import { beforeAll, describe, it, expect } from "vitest";
import { HAS_PACKED_PNG } from "./test/pipelineSources";
import { createHash } from "node:crypto";
import { readdirSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  HERO_SHEETS, PACKED_VERSION, feetOf, framesOf, sheetUrl,
  maskTextureKey, maskUrlForSheet,
  type AnimName, type SheetSpec, originXOf } from "./heroAnims";
import manifest from "../../public/sprites/packed/manifest.json";

const HERE = dirname(fileURLToPath(import.meta.url));
const SPRITES_DIR = resolve(HERE, "../../public/sprites");
const PACKED_DIR = resolve(SPRITES_DIR, "packed");

/** Recursively key-sorted, whitespace-free JSON — the exact counterpart of
 *  canonical_json() in tools/repack_sheets.py. JSON.stringify already emits
 *  shortest-round-trip numbers and collapses an integral float to an integer,
 *  which is precisely the behaviour the Python side reimplements; the only
 *  thing missing from a plain JSON.stringify is the recursive key sort. */
function canonicalJson(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/** What the tests know about one PNG on disk: its real dimensions straight out
 *  of the IHDR chunk — deliberately NOT the manifest's own width/height,
 *  because checking the manifest against itself proves nothing (8-byte
 *  signature, 4-byte length, "IHDR", then two big-endian uint32s) — and its
 *  content fingerprint, the SAME recipe as tools/repack_sheets.py's
 *  sheet_fingerprint(): sha256 over the byte size, then the first and last
 *  128 KiB. The fingerprint is reimplemented here rather than shared on
 *  purpose: this test recomputing it independently is the whole point, and a
 *  cross-language disagreement fails immediately — the same arrangement
 *  canonicalJson()/_version already use. */
type OnDisk = { width: number; height: number; fingerprint: string };
const SHA_CHUNK = 128 * 1024;

async function readOnDisk(path: string): Promise<OnDisk> {
  const fh = await open(path, "r");
  try {
    const size = (await fh.stat()).size;
    const n = Math.min(SHA_CHUNK, size);
    const head = Buffer.alloc(n);
    const tail = Buffer.alloc(n);
    await fh.read(head, 0, n, 0);
    await fh.read(tail, 0, n, size - n);
    if (n < 24 || head.readUInt32BE(12) !== 0x49484452) throw new Error(`${path}: not a PNG (no IHDR)`);
    const fingerprint = createHash("sha256").update(String(size)).update(head).update(tail).digest("hex").slice(0, 16);
    return { width: head.readUInt32BE(16), height: head.readUInt32BE(20), fingerprint };
  } finally {
    await fh.close();
  }
}

/**
 * EVERY sheet and mask is read ONCE per run, here, and the tests below only
 * look the result up. They used to open the ~740 files themselves, the sheets
 * twice and the masks twice: about 350 ms a test on an idle machine, and past
 * the 5 s test timeout under a full parallel run with other suites
 * on the same disk (2026-10-12, several runs in a row). The reading is one
 * I/O phase with a deadline of its own; a file that cannot be read fails the
 * test that asks for it, by name, not the phase.
 */
const ON_DISK = new Map<string, OnDisk | Error>();
const DISK_READ_MS = 60_000;
const DISK_READS_AT_ONCE = 16;

function onDisk(path: string): OnDisk {
  const got = ON_DISK.get(path);
  if (got === undefined) throw new Error(`${path}: not read in the I/O phase - add it to its list`);
  if (got instanceof Error) throw got;
  return got;
}
const pngSize = (path: string): { width: number; height: number } => onDisk(path);
const sheetFingerprint = (path: string): string => onDisk(path).fingerprint;

// ── scope ──────────────────────────────────────────────────────────────────
// TEMPORARY: these characters predate tools/repack_sheets.py and have NO
// entries in packed/manifest.json at all, so the config-vs-manifest check has
// nothing to compare them against. They are listed EXPLICITLY rather than
// skipped by "is it in the manifest?" — a silent skip would also swallow a
// repacked character that accidentally lost its manifest entries, which is
// exactly the failure this file exists to catch.
// Remove a name from this list the moment that character is repacked.
// EMPTY ON PURPOSE — the debt is gone because its CARRIERS were removed from
// HERO_SHEETS (aqua, aqua01-04, the Memfis prototype, mage all left with the Sprite
// Lab catalog cleanup), NOT because any of them was repacked. Nothing was
// fixed; the pre-repack states simply no longer ship. Every character still in
// HERO_SHEETS is repacked (or, for `knight`, packed under the current rules
// from the start). A NEW character must never be added here — the assertions
// below are what force it through the pipeline instead.
const NOT_YET_REPACKED = [] as const;

const MAX_SHEET_PX = 4096;
const FEET_MIN = 0.5;
const FEET_MAX = 1.0;
const DIRECTIONAL_SPREAD_MAX_PX = 3.0;

type ManifestEntry = {
  frameWidth: number; frameHeight: number; cols: number; rows: number;
  frames: number; width: number; height: number; scale: number; feetRatio: number;
};
type Meta = {
  directional: boolean; views: string[]; scale: number;
  idleCentroids: Record<string, number>; idleCentroidSpread: number;
  feetRatio: number | Record<string, number>;
  originX?: Record<string, number>;
};
const MAN = manifest as unknown as Record<string, ManifestEntry & Partial<Meta>>;

// every non-sheet key is underscore-prefixed: `_meta_<char>` and `_version`
const isMeta = (k: string) => k.startsWith("_");
const sheetKeys = Object.keys(MAN).filter((k) => !isMeta(k));
const metaFor = (char: string) => MAN[`_meta_${char}`] as unknown as Meta | undefined;

beforeAll(async () => {
  const masks = sheetKeys.map((k) => (MAN[k] as { mask?: string }).mask).filter((m): m is string => !!m);
  const paths = [...new Set([...sheetKeys.map((k) => `${k}.png`), ...masks].map((f) => resolve(PACKED_DIR, f)))];
  let next = 0;
  await Promise.all(Array.from({ length: DISK_READS_AT_ONCE }, async () => {
    while (next < paths.length) {
      const path = paths[next++]!;
      ON_DISK.set(path, await readOnDisk(path).catch((e: unknown) => (e instanceof Error ? e : new Error(String(e)))));
    }
  }));
}, DISK_READ_MS);

/** `<char>_<view>_<anim><optional yaw tag>` */
function splitKey(k: string): { char: string; view: string; anim: string; tag: string | null } {
  const p = k.split("_");
  const char = p[0]!, view = p[1]!;
  let anim = p.slice(2).join("_");
  let tag: string | null = null;
  for (const base of ["spell1", "spell2", "spell3"]) {
    if (anim.startsWith(base) && anim !== base) {
      tag = anim.slice(base.length);
      anim = base;
      break;
    }
  }
  return { char, view, anim, tag };
}

const repackedChars = [...new Set(sheetKeys.map((k) => splitKey(k).char))].sort();

// ── pure validators (also exercised against broken fixtures below) ──────────
export function checkSheetSize(e: { width: number; height: number }, max = MAX_SHEET_PX): string[] {
  const bad: string[] = [];
  if (e.width > max) bad.push(`width ${e.width} > ${max}`);
  if (e.height > max) bad.push(`height ${e.height} > ${max}`);
  return bad;
}

export function checkUniformFrameSize(specs: Partial<Record<AnimName, SheetSpec>>): string[] {
  const ws = new Set<number>(), hs = new Set<number>();
  for (const s of Object.values(specs)) {
    if (!s) continue;
    ws.add(s.frameWidth); hs.add(s.frameHeight);
  }
  const bad: string[] = [];
  if (ws.size > 1) bad.push(`frameWidth differs across animations: ${[...ws].join(", ")}`);
  if (hs.size > 1) bad.push(`frameHeight differs across animations: ${[...hs].join(", ")}`);
  return bad;
}

/** `fps` was removed from SheetSpec on purpose — it is DERIVED from
 *  targetDuration. A hand-authored one silently desynchronises from the frame
 *  count on the next repack, which is the bug that produced 10s animations. */
export function checkNoHandAuthoredFps(specs: Record<string, unknown>): string[] {
  const bad: string[] = [];
  for (const [anim, spec] of Object.entries(specs)) {
    if (spec && typeof spec === "object" && "fps" in (spec as object)) {
      bad.push(`${anim} has a hand-authored \`fps\` — use targetDuration instead`);
    }
  }
  return bad;
}

export function checkScale(scale: number): string[] {
  return scale > 1.0 ? [`scale ${scale} > 1.0 — that is an UPSCALE, never allowed`] : [];
}

export function checkFeet(feet: number, min = FEET_MIN, max = FEET_MAX): string[] {
  return feet >= min && feet <= max ? [] : [`feetOf ${feet} outside ${min}..${max}`];
}

/** For a directional character every view's idle must stand in the SAME
 *  place, or turning to face a target (setFigureDirection) jumps sideways. */
export function checkDirectionalSpread(centroids: Record<string, number>,
                                       max = DIRECTIONAL_SPREAD_MAX_PX): string[] {
  const vals = Object.values(centroids);
  if (vals.length < 2) return [];
  const spread = Math.max(...vals) - Math.min(...vals);
  return spread <= max ? [] : [`idle centroid spread ${spread.toFixed(2)}px > ${max}px across views`];
}

/** THE THIRD SIDE OF THE TRIANGLE (added 21.8).
 *  config-vs-manifest can agree perfectly while the browser reads a
 *  completely different FILE — that is exactly what happened on 21.8, when a
 *  cached bundle without `spriteDir` pulled the pre-repack sheet from
 *  /sprites/ (skeleton 7888x8032) instead of /sprites/packed/ (2853x2744).
 *  These four check the manifest against the PNG bytes on disk and against
 *  which files exist at all. */
export function checkFrameDivides(
  png: { width: number; height: number },
  frame: { frameWidth: number; frameHeight: number },
): string[] {
  const bad: string[] = [];
  if (png.width % frame.frameWidth !== 0)
    bad.push(`png_width ${png.width} % frameWidth ${frame.frameWidth} = ${png.width % frame.frameWidth} (must be 0)`);
  if (png.height % frame.frameHeight !== 0)
    bad.push(`png_height ${png.height} % frameHeight ${frame.frameHeight} = ${png.height % frame.frameHeight} (must be 0)`);
  return bad;
}

/** cols the CONFIG claims must equal the cols the PIXELS actually contain. */
export function checkColsFromPixels(
  pngWidth: number, frameWidth: number, cfgCols: number | undefined,
): string[] {
  const pxCols = Math.round(pngWidth / frameWidth);
  return pxCols === cfgCols
    ? []
    : [`cols: config=${cfgCols} but png_width/frameWidth = ${pngWidth}/${frameWidth} = ${pxCols}`];
}

/** A repacked character MUST resolve to /sprites/packed. Omitting spriteDir
 *  falls back to SPRITE_DIR ("/sprites"), where the old mismatched sheets
 *  used to live — that fallback is the bug, so it is a hard failure here. */
export function checkSpriteDir(char: string, spriteDir: string | undefined): string[] {
  return spriteDir === "/sprites/packed"
    ? []
    : [`${char}: spriteDir=${spriteDir ?? "(unset -> /sprites)"} — repacked characters must be "/sprites/packed"`];
}

/** No file of a repacked character may exist in web/public/sprites/ any more.
 *  If one reappears, a stale bundle can reach it over HTTP and the 21.8 bug
 *  comes straight back. Pre-repack sheets live in web/_legacy_prerepack/,
 *  outside public/, unreachable by the dev server and excluded from builds. */
export function checkNoLegacySheets(filesInSpritesDir: string[], repacked: readonly string[]): string[] {
  return filesInSpritesDir
    .filter((f) => repacked.some((c) => f.startsWith(`${c}_`)))
    .map((f) => `web/public/sprites/${f} — a repacked character's sheet must not exist here (move it to web/_legacy_prerepack/)`);
}

export function checkConfigMatchesManifest(
  cfg: { frames: number | null; cols: number | undefined; frameWidth: number; frameHeight: number },
  man: { frames: number; cols: number; frameWidth: number; frameHeight: number },
): string[] {
  const bad: string[] = [];
  if (cfg.frames !== man.frames) bad.push(`frames: config=${cfg.frames} manifest=${man.frames}`);
  if (cfg.cols !== man.cols) bad.push(`cols: config=${cfg.cols} manifest=${man.cols}`);
  if (cfg.frameWidth !== man.frameWidth) bad.push(`frameWidth: config=${cfg.frameWidth} manifest=${man.frameWidth}`);
  if (cfg.frameHeight !== man.frameHeight) bad.push(`frameHeight: config=${cfg.frameHeight} manifest=${man.frameHeight}`);
  return bad;
}

// ── the real data ──────────────────────────────────────────────────────────
describe.skipIf(!HAS_PACKED_PNG)("sprite pipeline: packed sheets", () => {
  it("has a manifest with sheets and a _meta block per repacked character", () => {
    expect(sheetKeys.length).toBeGreaterThan(0);
    expect(repackedChars.length).toBeGreaterThan(0);
    for (const char of repackedChars) {
      expect(metaFor(char), `_meta_${char} missing — run tools/backfill_meta.py`).toBeTruthy();
    }
  });

  it("no sheet exceeds 4096px on either axis", () => {
    const bad = sheetKeys.flatMap((k) => checkSheetSize(MAN[k]!).map((m) => `${k}: ${m}`));
    expect(bad).toEqual([]);
  });

  it("every sheet's PNG divides evenly into its frame grid (real pixels)", () => {
    const bad = sheetKeys.flatMap((k) => {
      const png = pngSize(resolve(PACKED_DIR, `${k}.png`));
      return checkFrameDivides(png, MAN[k]!).map((m) => `${k}: ${m}`);
    });
    expect(bad).toEqual([]);
  });

  it("cols in HERO_SHEETS equals png_width / frameWidth (real pixels)", () => {
    const bad = sheetKeys.flatMap((k) => {
      const { char, anim } = splitKey(k);
      const spec = HERO_SHEETS[char]?.anims?.[anim as AnimName];
      if (!spec) return [`${k}: no HERO_SHEETS entry for ${char}/${anim}`];
      const png = pngSize(resolve(PACKED_DIR, `${k}.png`));
      return checkColsFromPixels(png.width, MAN[k]!.frameWidth, spec.cols).map((m) => `${k}: ${m}`);
    });
    expect(bad).toEqual([]);
  });

  it("_version is the sha12 of the manifest's own content (cache-bust anchor)", () => {
    // Non-circular by construction: `_version` itself is excluded from the
    // hashed body, so stamping the value back cannot change it. Same recipe as
    // tools/repack_sheets.py manifest_version() — this test is what makes the
    // two stay in agreement, and it fails on a hand-edited or stale _version.
    const raw = MAN as unknown as Record<string, unknown>;
    expect(typeof raw._version, "_version missing — re-run tools/repack_sheets.py").toBe("string");
    const body: Record<string, unknown> = {};
    for (const k of Object.keys(raw)) if (k !== "_version") body[k] = raw[k];
    const want = createHash("sha256").update(canonicalJson(body)).digest("hex").slice(0, 12);
    expect(raw._version).toBe(want);
  });

  it("sheetUrl cache-busts packed sheets and leaves the others bare", () => {
    expect(PACKED_VERSION).toMatch(/^[0-9a-f]{12}$/);
    // repacked -> ?v=<manifest sha>
    expect(sheetUrl("skeleton", "idle", "front")).toBe(
      `/sprites/packed/skeleton_front_idle.png?v=${PACKED_VERSION}`);
    expect(sheetUrl("flena", "spell1", "ne", "m45")).toBe(
      `/sprites/packed/flena_ne_spell1m45.png?v=${PACKED_VERSION}`);
    // not repacked -> unchanged, no query string
    expect(sheetUrl("aqua03", "idle", "back")).toBe("/sprites/aqua03_back_idle.png");
    expect(sheetUrl("mage", "hit")).toBe("/sprites/mage_hit.png");
  });

  it("every repacked character declares spriteDir = /sprites/packed", () => {
    const bad = repackedChars.flatMap((c) => checkSpriteDir(c, HERO_SHEETS[c]?.spriteDir));
    expect(bad).toEqual([]);
  });

  it("no repacked character's sheet is left in web/public/sprites/ (21.8 cache trap)", () => {
    const files = readdirSync(SPRITES_DIR, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.endsWith(".png"))
      .map((d) => d.name);
    expect(checkNoLegacySheets(files, repackedChars)).toEqual([]);
  });

  it("never upscales (scale <= 1.0)", () => {
    const bad = repackedChars.flatMap((c) => checkScale(metaFor(c)!.scale).map((m) => `${c}: ${m}`));
    expect(bad).toEqual([]);
  });

  it("directional characters have every view's idle on the same spot (<= 3px)", () => {
    const bad: string[] = [];
    for (const char of repackedChars) {
      const meta = metaFor(char)!;
      if (!meta.directional) continue;
      bad.push(...checkDirectionalSpread(meta.idleCentroids).map((m) => `${char}: ${m}`));
    }
    expect(bad).toEqual([]);
  });
});

describe("sprite pipeline: HERO_SHEETS config", () => {
  it("every REPACKED character's animations share one frameWidth/frameHeight", () => {
    const bad: string[] = [];
    for (const char of repackedChars) {
      const sheets = HERO_SHEETS[char];
      if (!sheets) continue;
      bad.push(...checkUniformFrameSize(sheets.anims).map((m) => `${char}: ${m}`));
    }
    expect(bad).toEqual([]);
  });

  it("KNOWN DEBT: exactly these not-yet-repacked characters still have per-animation frame sizes", () => {
    // aqua was packed BEFORE the one-shared-crop-box rule existed, so its
    // animations have different frame sizes and the character visibly changes
    // size when the animation switches — precisely what the shared crop box
    // prevents. Repacking fixes it; aqua additionally needs a fresh Blender
    // render first, because its <char>_render_out was deleted (that loss is why a
    // render_out is never deleted).
    //
    // `mage` used to be listed here too. It is not fixed — it is REDUCED: its
    // idle/attack/cast were flat-triangle placeholders and are gone (moved to
    // web/_legacy_prerepack/placeholders/), leaving one real animation, and a
    // single animation cannot mismatch itself. It stays in NOT_YET_REPACKED.
    //
    // Pinned as an exact list on purpose: a NEW character with this defect
    // fails here instead of quietly joining the debt pile.
    const offenders = Object.keys(HERO_SHEETS)
      .filter((c) => !repackedChars.includes(c))
      .filter((c) => checkUniformFrameSize(HERO_SHEETS[c]!.anims).length > 0)
      .sort();
    // Was ["aqua"] — the last carrier of the per-animation frame-size defect.
    // It left HERO_SHEETS with the catalog cleanup, so the list is now empty:
    // the debt vanished with its carrier, it was never fixed.
    expect(offenders).toEqual([]);
  });

  it("no animation anywhere carries a hand-authored `fps` (it is derived)", () => {
    const bad: string[] = [];
    for (const [char, sheets] of Object.entries(HERO_SHEETS)) {
      bad.push(...checkNoHandAuthoredFps(sheets.anims as Record<string, unknown>)
        .map((m) => `${char}.${m}`));
    }
    expect(bad).toEqual([]);
  });

  it("feetOf is within 0.5..1.0 for every character and view", () => {
    const bad: string[] = [];
    for (const [char, sheets] of Object.entries(HERO_SHEETS)) {
      const views = new Set<string>();
      for (const s of Object.values(sheets.anims)) (s?.views ?? []).forEach((v) => views.add(v));
      for (const v of views.size ? [...views] : [null]) {
        bad.push(...checkFeet(feetOf(char, v as never)).map((m) => `${char}/${v}: ${m}`));
      }
    }
    expect(bad).toEqual([]);
  });

  it("the not-yet-repacked list only names characters that really have no manifest entries", () => {
    // guards the exclusion list itself: once a character IS repacked, leaving
    // its name here would silently exempt it from the check below forever.
    for (const char of NOT_YET_REPACKED) {
      expect(repackedChars, `${char} IS repacked now — remove it from NOT_YET_REPACKED`)
        .not.toContain(char);
    }
  });

  it("every HERO_SHEETS character is either repacked or explicitly excluded", () => {
    // An elemental variant (HeroSheets.sheetsFrom) has no art of its own, so
    // there is nothing of its to repack and nothing of its in the manifest.
    // It is excluded HERE and checked in the test below instead — not added to
    // NOT_YET_REPACKED, which means "owes the pipeline a run" and would be a
    // debt that can never be paid off.
    const unaccounted = Object.keys(HERO_SHEETS)
      .filter((c) => !HERO_SHEETS[c]!.sheetsFrom)
      .filter((c) => !repackedChars.includes(c) && !(NOT_YET_REPACKED as readonly string[]).includes(c));
    expect(unaccounted, "unknown character — repack it, or add it to NOT_YET_REPACKED with a comment")
      .toEqual([]);
  });

  // The variant's own half of that check. It is not exempt from the pipeline,
  // it INHERITS it: the sheets it draws are somebody else's, and those must be
  // real, repacked and not themselves borrowed. Without this, `sheetsFrom` is
  // a hole in the rule above — any typo'd or dangling source id would just
  // drop the character out of every pipeline assertion in this file.
  it("every variant borrows from a real, repacked, non-variant character", () => {
    const bad: string[] = [];
    for (const [id, sheets] of Object.entries(HERO_SHEETS)) {
      const from = sheets.sheetsFrom;
      if (!from) continue;
      if (!HERO_SHEETS[from]) { bad.push(`${id}: sheetsFrom "${from}" is not a character`); continue; }
      if (HERO_SHEETS[from]!.sheetsFrom) bad.push(`${id}: sheetsFrom "${from}" is itself a variant`);
      if (!repackedChars.includes(from)) bad.push(`${id}: sheetsFrom "${from}" is not repacked`);
    }
    expect(bad, "an elemental variant draws sheets that the pipeline never produced").toEqual([]);
  });

  // A variant must not carry its own geometry. Every one of these numbers is
  // a measurement OF THE SOURCE'S SHEETS, and those are the sheets that
  // render, so a value written on the variant is a second copy free to be
  // wrong — resolveVariants() inherits them precisely so there is only one.
  it("a variant's geometry is the source's, not a copy", () => {
    const bad: string[] = [];
    for (const [id, sheets] of Object.entries(HERO_SHEETS)) {
      const from = sheets.sheetsFrom;
      const base = from ? HERO_SHEETS[from] : undefined;
      if (!base) continue;
      for (const field of ["feet", "charFrac", "originX", "spriteDir", "naming"] as const) {
        expect(sheets[field], `${id}.${field} differs from ${from}`).toEqual(base[field]);
      }
      expect(Object.keys(sheets.anims).sort(), `${id} has different animations from ${from}`)
        .toEqual(Object.keys(base.anims).sort());
    }
    expect(bad).toEqual([]);
  });
});

describe("sprite pipeline: config <-> manifest (the 20.8 regression guard)", () => {
  it("frames/cols/frameWidth/frameHeight in HERO_SHEETS match the packed sheets", () => {
    const bad: string[] = [];
    for (const char of repackedChars) {
      const sheets = HERO_SHEETS[char];
      if (!sheets) {
        bad.push(`${char}: packed sheets exist but HERO_SHEETS has no entry`);
        continue;
      }
      for (const [anim, spec] of Object.entries(sheets.anims)) {
        if (!spec) continue;
        for (const view of spec.views ?? []) {
          const man = MAN[`${char}_${view}_${anim}`];
          if (!man) { bad.push(`${char}_${view}_${anim}: in config, missing from manifest`); continue; }
          bad.push(...checkConfigMatchesManifest(
            { frames: framesOf(char, anim as AnimName, view), cols: spec.cols,
              frameWidth: spec.frameWidth, frameHeight: spec.frameHeight },
            man,
          ).map((m) => `${char}_${view}_${anim}: ${m}`));
        }
      }
    }
    expect(bad).toEqual([]);
  });

  // ORIGIN-PROVING, not value-comparing: originX is asserted against
  // idleCentroids/frameWidth — the packer's OWN anchor divided by the frame it
  // was measured in — never against a second copy of the same number. A
  // hand-typed value that happens to look plausible fails this; only a value
  // that genuinely came from the packer's band_centroid passes.
  it("originX in HERO_SHEETS is the packer's own anchor over frameWidth", () => {
    const bad: string[] = [];
    for (const char of repackedChars) {
      const meta = metaFor(char)!;
      for (const view of meta.views) {
        const man = MAN[`${char}_${view}_idle`];
        if (!man) continue;
        const centroid = meta.idleCentroids?.[view];
        if (centroid === undefined) { bad.push(`${char}/${view}: no idleCentroid`); continue; }
        const want = centroid / man.frameWidth;
        const got = originXOf(char, view as never);
        if (Math.abs(got - want) > 1e-4) {
          bad.push(`${char}/${view}: config=${got} manifest-derived=${want.toFixed(5)}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  // A character with no measurement must fall back to the frame centre —
  // i.e. exactly the pre-originX behaviour, never a silent 0 or NaN.
  it("originXOf falls back to 0.5 for an unmeasured character", () => {
    expect(originXOf("definitely-not-a-character" as never)).toBe(0.5);
  });

  it("feetOf in HERO_SHEETS matches the manifest's measured feetRatio", () => {
    const bad: string[] = [];
    for (const char of repackedChars) {
      const meta = metaFor(char)!;
      for (const view of meta.views) {
        const man = MAN[`${char}_${view}_idle`];
        if (!man) continue;
        const cfg = feetOf(char, view as never);
        if (Math.abs(cfg - man.feetRatio) > 1e-4) {
          bad.push(`${char}/${view}: config=${cfg} manifest=${man.feetRatio}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });
});

// ── negative tests: prove each rule actually fires ──────────────────────────
describe("sprite pipeline: validators reject broken data", () => {
  it("rejects a sheet over 4096px", () => {
    expect(checkSheetSize({ width: 4097, height: 100 })).toHaveLength(1);
    expect(checkSheetSize({ width: 100, height: 5000 })).toHaveLength(1);
    expect(checkSheetSize({ width: 4096, height: 4096 })).toEqual([]);
  });

  it("rejects animations of one character with different frame sizes", () => {
    const broken = {
      idle: { frameWidth: 300, frameHeight: 400 },
      hit: { frameWidth: 320, frameHeight: 400 },
    } as unknown as Partial<Record<AnimName, SheetSpec>>;
    expect(checkUniformFrameSize(broken)[0]).toContain("frameWidth differs");
    expect(checkUniformFrameSize({
      idle: { frameWidth: 300, frameHeight: 400 },
      hit: { frameWidth: 300, frameHeight: 400 },
    } as unknown as Partial<Record<AnimName, SheetSpec>>)).toEqual([]);
  });

  it("rejects a hand-authored fps", () => {
    expect(checkNoHandAuthoredFps({ idle: { frames: 72, fps: 24 } })[0]).toContain("hand-authored");
    expect(checkNoHandAuthoredFps({ idle: { frames: 72, targetDuration: 3 } })).toEqual([]);
  });

  it("rejects an upscale", () => {
    expect(checkScale(1.0001)).toHaveLength(1);
    expect(checkScale(1.0)).toEqual([]);
  });

  it("rejects an out-of-range feetOf", () => {
    expect(checkFeet(0.2)).toHaveLength(1);
    expect(checkFeet(1.4)).toHaveLength(1);
    expect(checkFeet(0.98)).toEqual([]);
  });

  it("rejects a directional character whose views drifted apart", () => {
    expect(checkDirectionalSpread({ ne: 150, nw: 173, se: 151, sw: 140 })[0]).toContain("spread");
    expect(checkDirectionalSpread({ ne: 152.2, nw: 152.3, se: 151.9, sw: 152.0 })).toEqual([]);
  });

  it("rejects a PNG that does not divide evenly into its frame grid", () => {
    // the real 21.8 shape: config says 317x343 frames, the FILE is the old
    // 7888x8032 sheet -> 7888 % 317 = 274, not a whole number of columns
    expect(checkFrameDivides({ width: 7888, height: 8032 },
                             { frameWidth: 317, frameHeight: 343 })).toHaveLength(2);
    expect(checkFrameDivides({ width: 2853, height: 2744 },
                             { frameWidth: 317, frameHeight: 343 })).toEqual([]);
  });

  it("rejects cols that disagree with the real pixel width", () => {
    expect(checkColsFromPixels(2853, 317, 9)).toEqual([]);      // 2853/317 = 9
    expect(checkColsFromPixels(2853, 317, 8)).toHaveLength(1);  // config lies
    expect(checkColsFromPixels(7888, 317, 9)).toHaveLength(1);  // old sheet, right cols
  });

  it("rejects a repacked character without spriteDir = /sprites/packed", () => {
    expect(checkSpriteDir("skeleton", "/sprites/packed")).toEqual([]);
    expect(checkSpriteDir("skeleton", undefined)).toHaveLength(1);   // the 21.8 bug exactly
    expect(checkSpriteDir("skeleton", "/sprites")).toHaveLength(1);
  });

  it("rejects a repacked character's sheet reappearing in public/sprites/", () => {
    const repacked = ["skeleton", "zombie"] as const;
    expect(checkNoLegacySheets(["aqua_back_idle.png", "mage_hit.png"], repacked)).toEqual([]);
    expect(checkNoLegacySheets(["skeleton_front_idle.png"], repacked)).toHaveLength(1);
    // a name that only starts with the same letters must NOT trip it
    expect(checkNoLegacySheets(["skeletonx_front_idle.png"], repacked)).toEqual([]);
  });

  it("rejects a config that disagrees with the manifest (the real 20.8 bug)", () => {
    const man = { frames: 72, cols: 10, frameWidth: 334, frameHeight: 408 };
    expect(checkConfigMatchesManifest({ frames: 48, cols: 10, frameWidth: 334, frameHeight: 408 }, man)[0])
      .toContain("frames: config=48 manifest=72");
    expect(checkConfigMatchesManifest({ frames: 72, cols: 8, frameWidth: 334, frameHeight: 408 }, man)[0])
      .toContain("cols: config=8 manifest=10");
    expect(checkConfigMatchesManifest({ frames: 72, cols: 10, frameWidth: 334, frameHeight: 408 }, man))
      .toEqual([]);
  });
});

describe.skipIf(!HAS_PACKED_PNG)("sprite pipeline: packed sheets match their manifest entry's content", () => {
  // WHY THIS EXISTS. Commit 9ef196a fixed a deathknight idle/spell3 mismatch
  // where the PNGs on disk were a DIFFERENT render than the manifest
  // described — and this whole file passed both before and after it.
  // manifest.json was byte-identical between the two states, and both renders
  // shared the exact same dimensions and frame grid, so every geometry check
  // here agreed. Only the pixels differed, which nothing read.
  //
  // A fingerprint stamped at pack time and recomputed from disk here closes
  // exactly that gap: a sheet swapped without a repack now fails, while a
  // legitimate repack (which rewrites both) passes.

  const sheetKeys = Object.keys(manifest as Record<string, unknown>).filter((k) => !k.startsWith("_"));

  it("every sheet entry carries a sha", () => {
    const missing = sheetKeys.filter((k) => typeof (manifest as never as Record<string, { sha?: string }>)[k]?.sha !== "string");
    expect(missing, "run: python tools/repack_sheets.py --stamp-hashes").toEqual([]);
  });

  it("every sha matches the PNG actually on disk", () => {
    const mismatched: string[] = [];
    for (const k of sheetKeys) {
      const want = (manifest as never as Record<string, { sha: string }>)[k]!.sha;
      const got = sheetFingerprint(resolve(PACKED_DIR, `${k}.png`));
      if (got !== want) mismatched.push(`${k}: manifest ${want} vs disk ${got}`);
    }
    expect(
      mismatched,
      "a packed PNG differs from the manifest entry describing it — was a sheet replaced without a repack?",
    ).toEqual([]);
  });
});

/**
 * SKIN MASK SHEETS — the client half of the alignment guarantee.
 *
 * tools/repack_sheets.py --pack-mask guarantees the mask is BUILT against the
 * colour sheet's own geometry (it reproduces the pack and refuses to write when
 * the reproduction does not match the manifest). That guarantee is worth
 * nothing if the client then loads the wrong file, at the wrong size, for the
 * wrong sheet — the shader addresses both textures with ONE coordinate, so a
 * mask that is a different shape is silently sampled at the wrong place rather
 * than failing.
 *
 * These tests check the three things the shader assumes and cannot verify at
 * runtime: the file exists, it is exactly the sheet's size, and the URL the
 * client builds points at the name the packer wrote.
 */
describe.skipIf(!HAS_PACKED_PNG)("skin mask sheets", () => {
  const masked = sheetKeys.filter((k) => (MAN[k] as { mask?: string }).mask);

  it("at least one sheet actually has a mask", () => {
    // Guards every test below, all of which iterate `masked` and would pass on
    // an empty list. Once a mask exists, losing it must be a failure — that is
    // exactly the accident this file was written for (a config that stopped
    // matching the sheets, passing because nothing checked).
    expect(masked.length, "no mask sheet in the manifest — run repack_sheets.py --pack-mask").toBeGreaterThan(0);
  });

  it("the manifest names a mask only where the file is really there", () => {
    // Not "at least one exists": a character with no mask must produce NO
    // entry at all, because maskUrlForSheet returns null on the missing field
    // and the shader reads that as "recolour everything". A stale name here
    // would make it load Phaser's __MISSING chequer as a mask instead.
    const bad = masked.filter((k) => {
      try {
        return statSync(resolve(PACKED_DIR, (MAN[k] as { mask?: string }).mask!)).size === 0;
      } catch {
        return true;
      }
    });
    expect(bad, "manifest names a mask sheet that is not on disk").toEqual([]);
  });

  it("every mask sheet is EXACTLY its colour sheet's size", () => {
    // The alignment premise, stated in pixels. The shader samples the mask with
    // the sprite's own texture coordinate, so the two textures have to be the
    // same shape for one coordinate to mean the same thing in both — a mask
    // packed at, say, half size would land every sample a frame away.
    const bad = masked.flatMap((k) => {
      const entry = MAN[k] as { mask?: string; width: number; height: number };
      const png = pngSize(resolve(PACKED_DIR, entry.mask!));
      return png.width === entry.width && png.height === entry.height
        ? []
        : [`${k}: mask ${png.width}x${png.height} vs sheet ${entry.width}x${entry.height}`];
    });
    expect(bad).toEqual([]);
  });

  it("a mask sheet carries its OWN content hash, so a repack busts the cache", () => {
    // The mask ships at a fixed filename and the cache-bust `_version` is a
    // hash of this manifest — so unless the mask's own bytes are IN the
    // manifest, repacking one leaves _version identical and browsers keep
    // drawing the previous mask. That is not hypothetical: it happened the
    // first time a mask was repacked with two extra meshes protected. Same
    // name, same dimensions, different picture, identical _version.
    for (const k of masked) {
      const entry = MAN[k] as { mask?: string; maskSha?: string };
      expect(entry.maskSha, `${k} has a mask with no maskSha`).toBeTruthy();
      expect(entry.maskSha, `${k}: maskSha is stale`).toBe(
        sheetFingerprint(resolve(PACKED_DIR, entry.mask!)),
      );
    }
  });

  it("maskUrlForSheet points at the packer's own filename, cache-busted", () => {
    // Origin, not contents: the expected name is read back out of the manifest
    // entry rather than written here, so this cannot pass by agreeing with a
    // constant somebody copied into the test.
    for (const k of masked) {
      const name = (MAN[k] as { mask?: string }).mask!;
      const url = maskUrlForSheet(k);
      expect(url, `${k} has a mask in the manifest but no URL`).toBeTruthy();
      expect(url!.startsWith(`/sprites/packed/${name}`), `${k}: ${url} is not ${name}`).toBe(true);
      // Same cache-bust the sheet gets — a repacked mask ships at the same
      // filename, so without it a browser keeps serving the previous one.
      expect(url).toContain(`?v=${PACKED_VERSION}`);
    }
  });

  it("a sheet with no mask has no URL, rather than a guessed one", () => {
    const plain = sheetKeys.filter((k) => !(MAN[k] as { mask?: string }).mask);
    expect(plain.length, "every sheet has a mask — this test has nothing to prove").toBeGreaterThan(0);
    for (const k of plain) expect(maskUrlForSheet(k), `${k} invented a mask URL`).toBeNull();
  });

  it("the mask texture key is derived from the sheet key, never equal to it", () => {
    // The shader looks the mask up by the texture the sprite is CURRENTLY
    // drawing. If the two keys could collide, a sprite would sample its own
    // colour sheet as its mask, and every bright pixel would count as skin.
    for (const k of sheetKeys) {
      expect(maskTextureKey(k)).not.toBe(k);
      expect(maskTextureKey(k).startsWith(k)).toBe(true);
    }
  });
});
