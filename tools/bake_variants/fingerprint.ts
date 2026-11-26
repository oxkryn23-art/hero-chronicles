/**
 * What a baked file was painted FROM, as one hash per file.
 *
 * The bake (bake.ts) writes these into manifest.json beside the files it
 * paints; web/src/lib/bakedArt.test.ts recomputes them from the repo as it is
 * and fails on any file whose inputs have moved since. So a row, a mask, a
 * head or the painter's code cannot change without the files being painted
 * again - the test names the command.
 *
 * WHAT GOES IN, per file:
 *   - the hero's own row in src/game/variants.ts, whole (a base has none), its
 *     element, and what the painter is actually handed: rampFor's answer with
 *     the avatar's AVATAR_ROW laid over it, the avatar's look (eyes, hair tips,
 *     ombre, glasses) and the aura palette;
 *   - the bytes of every image the painter reads: the head and its mask, the
 *     front and its mask, frame_slot for a framed tile;
 *   - the painter's own code (PAINTER_SOURCES), comments and blank space taken
 *     out, so a reworded comment does not ask for a repaint and a changed line
 *     of code does.
 * Changing anything in that list changes the hash; nothing outside it does.
 *
 * A MONSTER's avatar (2026-10-03) hashes the same way, from what it is painted
 * from: its BASE_RAMPS row (through rampFor), the head render's bytes, and
 * MONSTER_PAINTER_SOURCES - the heroes' painter plus the monster painter.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { rampFor } from "../../web/src/lib/combat/elementRamp";
import { avatarLookFor } from "../../web/src/lib/heroAvatarLook";
import { avatarPalette } from "../../web/src/lib/heroAvatarAura";
import { avatarOf, avatarMaskOf, frontOf, frontMaskOf } from "../../web/src/lib/heroArt";
import { AVATAR_KINDS, MONSTER_AVATAR_KINDS, kindName, isBaked, type AvatarKind } from "../../web/src/lib/bakedArt";
import { MONSTER_AVATAR_ART, monsterHeadOf, monsterMaskOf, monsterBackdropOf } from "../../web/src/lib/monsterArt";
import { PAINT_SCALE, platformGlow, bodyRecolour, plainBodyArt } from "../../web/src/lib/bake/paintArt";
import { INSET } from "../../web/src/lib/ui/nineSlice";
import { frameSrc } from "../../web/src/lib/ui/tint";
import { VARIANT_BY_ID, ELEMENTAL_VARIANTS } from "../../src/game/variants";
import { DEFAULT_CONFIG } from "../../src/game/config";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLIC = resolve(REPO, "web", "public");

/** The painter: every file whose code decides a baked pixel. */
export const PAINTER_SOURCES = [
  "tools/bake_variants/page.ts",
  "web/src/lib/bake/paintArt.ts",
  "web/src/lib/heroAvatarAura.ts",
  "web/src/lib/heroAvatarLook.ts",
  "web/src/lib/heroAvatarEyes.ts",
  "web/src/lib/combat/rampCanvas.ts",
  "web/src/lib/combat/elementRamp.ts",
  "web/src/lib/elementGlow.ts",
  "web/src/lib/heroArt.ts",
  "web/src/lib/ui/nineSlice.ts",
  "web/src/lib/ui/tint.ts",
  "web/src/lib/assetPreload.ts",
] as const;

const sha = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** Code without its comments and blank space. Strings are left alone. */
export function codeOnly(src: string): string {
  let out = "", i = 0;
  while (i < src.length) {
    const c = src[i]!, n = src[i + 1];
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { i = src.indexOf("*/", i + 2); i = i < 0 ? src.length : i + 2; continue; }
    if (c === '"' || c === "'" || c === "`") {
      const q = c; let j = i + 1;
      while (j < src.length && src[j] !== q) j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1); i = j + 1; continue;
    }
    out += c; i++;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** The monster painter: the heroes' (it draws the head through paintHeroAvatar) and its own. */
export const MONSTER_PAINTER_SOURCES = [
  ...PAINTER_SOURCES,
  "web/src/lib/monsterAvatarAura.ts",
  "web/src/lib/monsterArt.ts",
] as const;

const sourcesHash = (files: readonly string[]): string =>
  sha(files.map((f) => `${f}\n${codeOnly(readFileSync(resolve(REPO, f), "utf8"))}`).join("\n"));

let painterHash: string | null = null;
export function painterSourcesHash(): string {
  return (painterHash ??= sourcesHash(PAINTER_SOURCES));
}

let monsterPainterHash: string | null = null;
export function monsterPainterSourcesHash(): string {
  return (monsterPainterHash ??= sourcesHash(MONSTER_PAINTER_SOURCES));
}

const fileHashes = new Map<string, string>();
/** sha256 of a public asset, by its url (query dropped). */
export function assetHash(url: string | null | undefined): string | null {
  if (!url) return null;
  const path = url.split("?")[0]!;
  let h = fileHashes.get(path);
  if (!h) { h = sha(readFileSync(resolve(PUBLIC, "." + path))); fileHashes.set(path, h); }
  return h;
}

/** Every hero the bake covers: each base with a head avatar, and its variants. */
export function bakedHeroIds(): string[] {
  const bases = [...new Set(ELEMENTAL_VARIANTS.map((v) => v.base))];
  const all = [...Object.keys(DEFAULT_CONFIG.heroes), ...ELEMENTAL_VARIANTS.map((v) => v.id), ...bases];
  return [...new Set(all)].filter(isBaked).sort();
}

/** Every monster the bake covers: each one with a head avatar. */
export const bakedMonsterIds = (): string[] => [...MONSTER_AVATAR_ART].sort();

const elementOf = (id: string): string | null =>
  (DEFAULT_CONFIG.heroes as Record<string, { element?: string }>)[id]?.element ?? null;

function hero(id: string) {
  const look = avatarLookFor(id);
  return { id, row: VARIANT_BY_ID[id] ?? null, element: elementOf(id), ramp: rampFor(id, look.row ?? undefined), look };
}

const hashOf = (inputs: unknown) => sha(JSON.stringify(inputs)).slice(0, 32);

export function avatarFingerprint(id: string, kind: AvatarKind): string {
  const h = hero(id);
  return hashOf({
    file: "avatar", kind: kindName(kind), ...h,
    palette: !kind.dim && h.element ? avatarPalette(h.element) : null,
    scale: PAINT_SCALE, inset: INSET,
    head: assetHash(avatarOf(id)), mask: assetHash(avatarMaskOf(id)),
    frame: kind.framed ? assetHash(frameSrc("frame_slot")) : null,
    painter: painterSourcesHash(),
  });
}

/**
 * A monster's avatar: its battle ramp (rampFor answers its BASE_RAMPS row),
 * the bytes of its head and of its mask when it has one, which background it
 * is painted on, and the monster painter's code. No element and no palette.
 */
export function monsterAvatarFingerprint(id: string, kind: AvatarKind): string {
  return hashOf({
    file: "monster", kind: kindName(kind), ...hero(id),
    scale: PAINT_SCALE, head: assetHash(monsterHeadOf(id)), mask: assetHash(monsterMaskOf(id)),
    backdrop: monsterBackdropOf(id), painter: monsterPainterSourcesHash(),
  });
}

function bodyInputs(id: string) {
  const h = hero(id);
  return {
    ...h, recoloured: !!bodyRecolour(id),
    art: assetHash(frontOf(id)), mask: assetHash(frontMaskOf(id)), plain: assetHash(plainBodyArt(id)),
    painter: painterSourcesHash(),
  };
}

export const bodyFingerprint = (id: string): string => hashOf({ file: "body", ...bodyInputs(id) });
export const platformFingerprint = (id: string): string =>
  hashOf({ file: "platform", ...bodyInputs(id), glow: platformGlow(id) });

/** Every file the bake owns, path (under web/public/heroes/baked, no .png) -> fingerprint. */
export function expectedFiles(ids: readonly string[] = bakedHeroIds(), monsters: readonly string[] = bakedMonsterIds()): Map<string, string> {
  const m = new Map<string, string>();
  for (const id of monsters) {
    for (const k of MONSTER_AVATAR_KINDS) m.set(`monsters/${id}/${kindName(k)}`, monsterAvatarFingerprint(id, k));
  }
  for (const id of ids) {
    for (const k of AVATAR_KINDS) m.set(`avatars/${id}/${kindName(k)}`, avatarFingerprint(id, k));
    m.set(`bodies/${id}`, bodyFingerprint(id));
    m.set(`platforms/${id}`, platformFingerprint(id));
  }
  return m;
}

export interface Manifest {
  /** One entry per file: what it was painted from, and its own bytes' hash. */
  files: Record<string, { fp: string; sha: string }>;
}

export const MANIFEST = resolve(REPO, "tools", "bake_variants", "manifest.json");
export const BAKED_DIR = resolve(PUBLIC, "heroes", "baked");

/**
 * The manifest key a file under BAKED_DIR belongs to: `avatars/x/128-slot` for its `.png`, and for the lighter
 * copies tools/sprite_webp/make_light.py writes beside it (`.webp`, `@1x.webp`) - which are not stray: the bake
 * keeps them, and make_light.py --check says when one is older than its PNG.
 */
export const bakedKeyOf = (rel: string): string => rel.replace(/(@1x)?\.webp$|\.png$/, "");

/** The revision the game puts on every baked url: one hash over every file's bytes. */
export function revOf(m: Manifest): string {
  return sha(Object.keys(m.files).sort().map((k) => `${k}:${m.files[k]!.sha}`).join("\n")).slice(0, 12);
}

export const fileSha = (abs: string): string => sha(readFileSync(abs));
