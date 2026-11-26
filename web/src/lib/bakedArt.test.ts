/**
 * THE BAKED PICTURES (bakedArt.ts, tools/bake_variants) - every hero's avatars,
 * full body and platform picture are files, and these tests are what keep the
 * files honest:
 *
 *   1. every hero has every file, and nothing else is there;
 *   2. no file is STALE - its inputs (the hero's row, the masks and art it was
 *      painted from, the painter's own code) hash as they did when it was
 *      painted (tools/bake_variants/fingerprint.ts). Change a row or a mask
 *      and this goes red until `npm run bake:variants` is run;
 *   3. no file was swapped by hand - its bytes are the ones the bake wrote;
 *   4. every avatar size a screen draws is one the bake paints;
 *   5. every VARIANT's hair and eyes read as its OWN element, on the avatar and
 *      on the body - and not as its base's colours (test/elementColour.ts has
 *      the ranges and where they came from). The bases are drawn as their own
 *      art on purpose and are not held to their element here;
 *   6. every MONSTER's avatar (2026-10-03) is its head in its BATTLE colour on
 *      the monsters' crimson smoke - not its raw render, not an aura.
 *
 * What this cannot see: the battle sprites, which are still recoloured by the
 * shader at run time.
 */
import { describe, it, expect } from "vitest";
import { HAS_PACKED_PNG } from "./test/pipelineSources";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { resolve, relative } from "node:path";
import { expectedFiles, bakedHeroIds, bakedMonsterIds, revOf, fileSha, avatarFingerprint, monsterAvatarFingerprint, MANIFEST, BAKED_DIR, bakedKeyOf, type Manifest }
  from "../../../tools/bake_variants/fingerprint";
import { TRIAL_PC } from "./arena/trialLayout";
import BAKED_WEBP from "./bakedWebp.json";
import { AVATAR_KINDS, MONSTER_AVATAR_KINDS, MONSTER_KINDS, kindName, bakedAvatarUrl, bakedBodyUrl, bakedPlatformUrl, bakedMonsterAvatarUrl } from "./bakedArt";
import { MONSTER_AVATAR_ART, MONSTER_EYES, monsterHeadOf, monsterMaskOf } from "./monsterArt";
import { BASE_RAMPS } from "./combat/elementRamp";
import { BAKED_REV } from "./bakedRev";
import { avatarMaskOf, frontMaskOf, HEAD_MASK_ART } from "./heroArt";
import { AVATAR_EYE_BOX } from "./heroAvatarLook";
import { ELEMENTAL_VARIANTS, VARIANT_BY_ID } from "../../../src/game/variants";
import { readPng, type Png } from "./test/readPng";
import { judge, deltaE, lab, SAME_AS_BASE_DE, type Element, type Region } from "./test/elementColour";
import { HEROES_BAR, GEAR_TILE_SIZE } from "./equipment/shared.js";
import { AVATAR as SACRIFICE_ROW, TARGET_CONTENT, FODDER_ROW } from "./sacrifice/sacrificeLayout";
import { CHEST_AVATAR_PX } from "./chestHeroes";
import { GRID_AVATAR_PX } from "./summon/gridAvatars";
import { RENDER as HEROES_RENDER } from "./equipment/heroesLayout";
import { RENDER as EQUIP_RENDER } from "./equipment/equipmentLayout";
import { DEFENSE_BAR as GUILD_DEFENSE_BAR, DEFENSE_TAB as GUILD_DEFENSE_TAB } from "./social/guildDetailLayout";
import { ROSTER as PC_ROSTER, PCH_DEFENSE } from "./equipment/pcHeroesLayout";
import { PICK } from "./arena/pickLayout";
import { TRIAL } from "./arena/trialLayout";

const PUBLIC = resolve(__dirname, "..", "..", "public");
const manifest = JSON.parse(readFileSync(MANIFEST, "utf8")) as Manifest;
const expected = expectedFiles();
const REBAKE = "run `npm run bake:variants`";

describe("the baked files", () => {
  it("covers every hero with a head avatar, and each variant of them", () => {
    const ids = bakedHeroIds();
    expect(ids.length).toBe(HEAD_MASK_ART.size + ELEMENTAL_VARIANTS.filter((v) => HEAD_MASK_ART.has(v.base)).length);
    expect(ids).toContain("walyn");
    expect(ids).toContain("lena");
  });

  it("every file is there, named in the manifest, and nothing else is", () => {
    const missing = [...expected.keys()].filter((p) => !existsSync(resolve(BAKED_DIR, `${p}.png`)));
    expect(missing, REBAKE).toEqual([]);
    expect(Object.keys(manifest.files).sort(), REBAKE).toEqual([...expected.keys()].sort());
    const onDisk: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d, { withFileTypes: true })) {
      const abs = resolve(d, f.name);
      if (f.isDirectory()) walk(abs); else onDisk.push(relative(BAKED_DIR, abs).split("\\").join("/"));
    } };
    walk(BAKED_DIR);
    // beside a PNG, its lighter copies (make_light.py) - each of a PNG the manifest names, and listed in bakedWebp.json
    const copies = onDisk.filter((f) => f.endsWith(".webp"));
    expect(copies.filter((f) => !expected.has(bakedKeyOf(f)) || !(`/heroes/baked/${bakedKeyOf(f)}.png` in BAKED_WEBP))).toEqual([]);
    expect(onDisk.filter((f) => !f.endsWith(".webp")).sort()).toEqual([...expected.keys()].map((p) => `${p}.png`).sort());
  });

  it.skipIf(!HAS_PACKED_PNG)("no file is stale: each was painted from the row, masks, art and painter there are now", () => {
    const stale = [...expected].filter(([p, fp]) => manifest.files[p]?.fp !== fp).map(([p]) => p);
    expect(stale, `${stale.length} baked files are out of date - ${REBAKE}`).toEqual([]);
  });

  it.skipIf(!HAS_PACKED_PNG)("no file was replaced by hand, and the game's ?v= is the manifest's", () => {
    const swapped = Object.entries(manifest.files)
      .filter(([p, { sha }]) => fileSha(resolve(BAKED_DIR, `${p}.png`)) !== sha).map(([p]) => p);
    expect(swapped, REBAKE).toEqual([]);
    expect(BAKED_REV).toBe(revOf(manifest));
  }, 60000);

  it("a changed row makes its files stale - the check can fail", () => {
    // ORIGIN: the fingerprint must come from the row, not from a copy of it.
    const row = VARIANT_BY_ID["walyn"]! as unknown as Record<string, unknown>;
    const kind = AVATAR_KINDS[0]!;
    const before = avatarFingerprint("walyn", kind);
    const was = row.floor;
    row.floor = 0.123;
    try { expect(avatarFingerprint("walyn", kind)).not.toBe(before); }
    finally { if (was === undefined) delete row.floor; else row.floor = was; }
    expect(avatarFingerprint("walyn", kind)).toBe(before);
  });

  it("covers every monster with a head avatar, at every monster size", () => {
    expect(bakedMonsterIds()).toEqual([...MONSTER_AVATAR_ART].sort());
    const monsterFiles = [...expected.keys()].filter((p) => p.startsWith("monsters/"));
    expect(monsterFiles.length).toBe(MONSTER_AVATAR_ART.size * MONSTER_AVATAR_KINDS.length);
  });

  it("a changed BASE_RAMPS row makes the monster's files stale - the check can fail", () => {
    // ORIGIN: a monster's head is drawn through its battle row, so its files
    // must hang on that row, not on a copy of it.
    const row = BASE_RAMPS["witch"] as unknown as Record<string, unknown>;
    const kind = MONSTER_KINDS.teamSelect;
    const before = monsterAvatarFingerprint("witch", kind);
    const was = row.floor;
    row.floor = 0.123;
    try { expect(monsterAvatarFingerprint("witch", kind)).not.toBe(before); }
    finally { row.floor = was; }
    expect(monsterAvatarFingerprint("witch", kind)).toBe(before);
  });

  it("the urls the game asks for are these files", () => {
    for (const id of MONSTER_AVATAR_ART) for (const k of MONSTER_AVATAR_KINDS) {
      const url = bakedMonsterAvatarUrl(id, k)!;
      expect(existsSync(resolve(PUBLIC, "." + url.split("?")[0])), url).toBe(true);
    }
    for (const k of AVATAR_KINDS) {
      const url = bakedAvatarUrl("walyn", k)!;
      expect(existsSync(resolve(PUBLIC, "." + url.split("?")[0]))).toBe(true);
    }
    for (const url of [bakedBodyUrl("walyn")!, bakedPlatformUrl("walyn")!]) {
      expect(existsSync(resolve(PUBLIC, "." + url.split("?")[0]))).toBe(true);
    }
  });
});

describe("every avatar a screen draws is baked", () => {
  // Read from the screens' own constants, so a screen that changes its size
  // without a bake fails here rather than drawing a spinner for good.
  const want: { size: number; framed: boolean; dim?: boolean; who: string }[] = [
    { size: HEROES_BAR.tileSize, framed: true, who: "Heroes/Equipment bar" },
    { size: GEAR_TILE_SIZE, framed: true, who: "Collection grid, Heroes defense slots" },
    { size: SACRIFICE_ROW, framed: true, who: "Sacrifice roster grid" },
    { size: SACRIFICE_ROW, framed: true, dim: true, who: "Sacrifice roster grid, locked" },
    { size: FODDER_ROW.size, framed: true, who: "Sacrifice: the small frames of the heroes about to be fed" },
    { size: TARGET_CONTENT.portrait, framed: true, who: "Sacrifice target" },
    { size: GUILD_DEFENSE_BAR.tileSize, framed: true, who: "My Guild: the defense tab's HEROES bar" },
    { size: GUILD_DEFENSE_TAB.slotSize, framed: true, who: "My Guild: the defense tab's slots" },
    { size: PC_ROSTER.size, framed: true, who: "PC Heroes window: the roster and the Collection grid" },
    { size: PCH_DEFENSE.size, framed: true, who: "PC Heroes window: the defense slots" },
    { size: PICK.slot, framed: true, who: "ranked pick: your team's slots" },
    { size: PICK.tile, framed: true, who: "ranked pick: your heroes" },
    { size: TRIAL.tile, framed: true, who: "event match preview: both drawn fours and the Agent" },
    { size: 176, framed: false, who: "team select (BattlePrep.svelte AVATAR_PX)" },
    { size: CHEST_AVATAR_PX, framed: false, who: "chest reward" },
    { size: GRID_AVATAR_PX, framed: false, who: "summon x10 grid" },
    { size: Math.round(HEROES_RENDER.h * 0.4), framed: false, who: "Heroes big square" },
    { size: Math.round(EQUIP_RENDER.h * 0.4), framed: false, who: "Equipment big square" },
  ];
  it.each(want)("$who: $size", (w) => {
    expect(AVATAR_KINDS.map(kindName)).toContain(kindName(w));
  });

  it("no kind is baked that no screen draws", () => {
    // 2026-10-11: the Sacrifice grid moved to 144 and its 72 px dimmed kind
    // was baked for every hero, for nothing, until it was found by hand.
    const drawn = new Set(want.map(kindName));
    expect(AVATAR_KINDS.map(kindName).filter((k) => !drawn.has(k))).toEqual([]);
  });

  it("the literal sizes above are still what those screens draw", () => {
    const src = (f: string) => readFileSync(resolve(__dirname, f), "utf8");
    expect(src("BattlePrep.svelte")).toMatch(/const AVATAR_PX = 176;/);
    // the enemy squares are the same board cell as the team's
    expect(MONSTER_KINDS.teamSelect.size).toBe(176);
    // Sacrifice draws its tiles at its layout's own sizes, never a literal
    const sacrifice = src("sacrifice/Sacrifice.svelte");
    expect(sacrifice).toMatch(/size=\{GRID\.size\}/);
    expect(sacrifice).toMatch(/size=\{FODDER_ROW\.size\}/);
    expect(sacrifice).toMatch(/size=\{TARGET\.slot\}/);
    // the ranked pick draws its layout's sizes too (110/104 drew empty rings, 2026-10-23)
    const pick = src("arena/RankedPick.svelte");
    expect(pick).toMatch(/size=\{PICK\.slot\}/);
    expect(pick).toMatch(/size=\{PICK\.tile\}/);
    // the event's preview too, and only at its layout's size
    const trial = src("arena/TrialPreview.svelte");
    expect(trial).toMatch(/size=\{TRIAL\.tile\}/);
    expect(trial).not.toMatch(/<HeroTile[^>]*size=\{(?!TRIAL\.tile\}|c\.tile\}|P\.opponent\.tile\})/);
    // ...and its PC window's two sizes are baked, framed
    for (const size of [TRIAL_PC.card.tile, TRIAL_PC.opponent.tile]) expect(AVATAR_KINDS.some((k) => k.size === size && k.framed), `${size}`).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// THE COLOUR CHECK
// ---------------------------------------------------------------------------

const file = (p: string) => resolve(BAKED_DIR, `${p}.png`);
const pngCache = new Map<string, Png>();
const png = (abs: string) => pngCache.get(abs) ?? pngCache.set(abs, readPng(abs)).get(abs)!;
const onDisk = (url: string) => resolve(PUBLIC, "." + url.split("?")[0]!);

/** Mask step as the shader reads it; unpainted is the last step, 6. */
const stepOf = (g: number) => (g / 255 > 0.05 ? Math.floor((g / 255) * 10 + 0.5) : 6);

/**
 * The opaque pixels of `img` where the mask (scaled to the image, nearest) is
 * that step and not skin, inside `box` (0..1 of the picture) when given.
 */
function pixels(img: Png, mask: Png, step: number, box?: readonly [number, number, number, number]): [number, number, number][] {
  const out: [number, number, number][] = [];
  const [x0, y0, x1, y1] = box ?? [0, 0, 1, 1];
  for (let y = Math.floor(y0 * img.h); y < Math.ceil(y1 * img.h); y++) {
    const my = Math.min(mask.h - 1, Math.floor(((y + 0.5) * mask.h) / img.h));
    for (let x = Math.floor(x0 * img.w); x < Math.ceil(x1 * img.w); x++) {
      const mx = Math.min(mask.w - 1, Math.floor(((x + 0.5) * mask.w) / img.w));
      const m = (my * mask.w + mx) * 4, i = (y * img.w + x) * 4;
      if (mask.px[m + 3]! === 0 || mask.px[m]! >= 128 || stepOf(mask.px[m + 1]!) !== step) continue;
      if (img.px[i + 3]! <= 200) continue;
      out.push([img.px[i]!, img.px[i + 1]!, img.px[i + 2]!]);
    }
  }
  return out;
}

const MASK_PX = 512;
const eyeBox = (base: string) => {
  const b = AVATAR_EYE_BOX[base];
  return b ? [b[0] / MASK_PX, b[1] / MASK_PX, b[2] / MASK_PX, b[3] / MASK_PX] as const : undefined;
};

interface Read { hair: Region | null; eyes: Region | null }
/** Hair and eyes of one hero's avatar (the 176 square) and body, judged as `element`. */
function read(id: string, art: string, element: Element): { avatar: Read; body: Read } {
  const base = VARIANT_BY_ID[art]?.base ?? art;
  const av = png(file(`avatars/${art}/176`)), avMask = png(onDisk(avatarMaskOf(art)!));
  const body = png(file(`bodies/${art}`)), bodyMask = png(onDisk(frontMaskOf(art)!));
  return {
    avatar: { hair: judge(pixels(av, avMask, 1), element), eyes: judge(pixels(av, avMask, 2, eyeBox(base)), element, true) },
    body: { hair: judge(pixels(body, bodyMask, 1), element), eyes: null },
  };
}

const variants = ELEMENTAL_VARIANTS.filter((v) => HEAD_MASK_ART.has(v.base));

describe("every variant's hair and eyes are its own element's colour", () => {
  it.each(variants.map((v) => [v.id, v.base, v.element] as const))("%s (%s, %s)", (id, base, element) => {
    const mine = read(id, id, element as Element);
    const theirs = read(base, base, element as Element); // the base's pixels, judged as MY element
    const faults: string[] = [];
    for (const surface of ["avatar", "body"] as const) {
      for (const part of ["hair", "eyes"] as const) {
        const m = mine[surface][part], b = theirs[surface][part];
        if (!m) { if (part === "hair") faults.push(`${surface} has no hair pixels`); continue; }
        if (!m.ok) faults.push(`${surface} ${part} is not ${element} (L* ${m.L.toFixed(0)}, share ${m.share?.toFixed(2) ?? "-"})`);
        // its base's colour, where that colour is not already this element's
        if (b && !b.ok && deltaE(m, b) < SAME_AS_BASE_DE) faults.push(`${surface} ${part} stayed its base's colour (dE ${deltaE(m, b).toFixed(1)})`);
      }
    }
    expect(faults).toEqual([]);
  });

  // feeklite's narrow row window [0, 0.36] burnt one iris flat white and left
  // the other a blotch (2026-10-02, fixed by his eye window in heroAvatarLook.ts).
  it.each(variants.map((v) => [v.id, v.base] as const))("%s's irises are not burnt out (%s's eye box)", (id, base) => {
    const av = png(file(`avatars/${id}/176`)), avMask = png(onDisk(avatarMaskOf(id)!));
    const box = eyeBox(base);
    if (!box) return;
    const mid = (box[0] + box[2]) / 2;
    for (const half of [[box[0], box[1], mid, box[3]], [mid, box[1], box[2], box[3]]] as const) {
      const px = pixels(av, avMask, 2, half);
      if (!px.length) continue;
      const white = px.filter(([r, g, b]) => lab(r, g, b)[0] >= 92).length / px.length;
      expect(white, `${id}: ${(white * 100).toFixed(0)}% of an iris at L* 92 or more`).toBeLessThan(0.1);
    }
  });

  it("the check fails a variant drawn in its base's colours - it is not a check nobody can fail", () => {
    // walyn is lena (light, blond) in water: lena's own pixels must not pass as water
    const asIf = read("walyn", "lena", "water");
    expect(asIf.avatar.hair!.ok).toBe(false);
    expect(asIf.body.hair!.ok).toBe(false);
    // and the real walyn does pass, so the line is between the two
    expect(read("walyn", "walyn", "water").avatar.hair!.ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// THE MONSTERS (2026-10-03)
// ---------------------------------------------------------------------------

/**
 * The baked 176 square's pixels where the head render is solid (`head`), or
 * where it is empty and only the background shows (`background`) - its alpha,
 * scaled nearest. Not the corners: a gargoyle's wings and a knight's spiked
 * shoulders reach into them.
 */
function monsterPixels(id: string, img: Png, part: "head" | "background"): [number, number, number][] {
  const head = png(onDisk(monsterHeadOf(id)!));
  const out: [number, number, number][] = [];
  for (let y = 0; y < img.h; y++) {
    const hy = Math.min(head.h - 1, Math.floor(((y + 0.5) * head.h) / img.h));
    for (let x = 0; x < img.w; x++) {
      const hx = Math.min(head.w - 1, Math.floor(((x + 0.5) * head.w) / img.w));
      const a = head.px[(hy * head.w + hx) * 4 + 3]!;
      if (part === "head" ? a < 250 : a > 0) continue;
      const i = (y * img.w + x) * 4;
      out.push([img.px[i]!, img.px[i + 1]!, img.px[i + 2]!]);
    }
  }
  return out;
}

// a palette's element: `earth-hot` is earth (the bone golem's row) - the set's suffix names the palette, not the element
const battleElement = (id: string) => BASE_RAMPS[id]!.ramp!.replace(/-.*$/, "") as Element;

// Measured on the bake of 2026-10-04 (the boss's tests at the end): his eyes
// sit 5.3 off the render's own pixels on average - the 512 -> 352 resample -
// and his recoloured helmet 40.1; the gargoyle's eyes 4.5, the rest of his head 30.6.
const EYES_KEPT_MAX = 8, HELMET_RECOLOURED_MIN = 20, CORONA_MIN = 1.25;

describe("every monster's avatar is its head in its battle colour, on the monsters' crimson", () => {
  it.each([...MONSTER_AVATAR_ART])("%s", (id) => {
    const av = png(file(`monsters/${id}/176`));
    const head = judge(monsterPixels(id, av, "head"), battleElement(id));
    expect(head, `${id}: no solid head pixels`).not.toBeNull();
    expect(head!.ok, `${id}'s head is not ${battleElement(id)} (L* ${head!.L.toFixed(0)}, share ${head!.share?.toFixed(2)})`).toBe(true);
    // crimson: red's own hue band, the one fire is judged by
    expect(judge(monsterPixels(id, av, "background"), "fire")!.ok, `${id}'s background is not the crimson smoke`).toBe(true);
  });

  it("the check fails a raw head and a hero's aura - it is not a check nobody can fail", () => {
    // the head render as it comes out of Blender, untinted
    for (const id of ["skeleton", "witch"]) {
      const raw = png(onDisk(monsterHeadOf(id)!));
      const solid: [number, number, number][] = [];
      for (let i = 0; i < raw.w * raw.h; i++) if (raw.px[i * 4 + 3]! >= 250) solid.push([raw.px[i * 4]!, raw.px[i * 4 + 1]!, raw.px[i * 4 + 2]!]);
      expect(judge(solid, battleElement(id))!.ok, `${id}'s raw render passed as ${battleElement(id)}`).toBe(false);
    }
    // a water hero's aura, where the skeleton's background is, is not crimson
    expect(judge(monsterPixels("skeleton", png(file("avatars/walyn/176")), "background"), "fire")!.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// THE BOSS (2026-10-04): his eyes kept by his mask, his own corona
// ---------------------------------------------------------------------------

/** Pixels of the baked 176 square and of the head render, side by side, where the mask is (or is not) red. */
function underMask(id: string, red: boolean): { baked: [number, number, number][]; render: [number, number, number][] } {
  const img = png(file(`monsters/${id}/176`));
  const head = png(onDisk(monsterHeadOf(id)!)), mask = png(onDisk(monsterMaskOf(id)!));
  const baked: [number, number, number][] = [], render: [number, number, number][] = [];
  for (let y = 0; y < img.h; y++) {
    const hy = Math.min(head.h - 1, Math.floor(((y + 0.5) * head.h) / img.h));
    for (let x = 0; x < img.w; x++) {
      const hx = Math.min(head.w - 1, Math.floor(((x + 0.5) * head.w) / img.w));
      const h = (hy * head.w + hx) * 4;
      if (head.px[h + 3]! < 250) continue;
      // only the mask's solid inside and solid outside - not the rim it was grown by
      if (red ? mask.px[h]! < 250 : mask.px[h]! > 0) continue;
      const i = (y * img.w + x) * 4;
      baked.push([img.px[i]!, img.px[i + 1]!, img.px[i + 2]!]);
      render.push([head.px[h]!, head.px[h + 1]!, head.px[h + 2]!]);
    }
  }
  return { baked, render };
}

const meanDiff = (a: [number, number, number][], b: [number, number, number][]) =>
  a.reduce((t, p, i) => t + Math.abs(p[0] - b[i]![0]) + Math.abs(p[1] - b[i]![1]) + Math.abs(p[2] - b[i]![2]), 0) / (3 * a.length);

// The eyes each mask keeps, and the colour they are.
const MASKED_EYES: Readonly<Record<string, Element>> = { deathknight: "water", gargoyle: "fire" };

describe("a masked monster's eyes are its own: the deathknight's blue, the gargoyle's red", () => {
  it("they two ship a mask, and no one else", () => {
    expect([...MONSTER_AVATAR_ART].filter((id) => monsterMaskOf(id)).sort()).toEqual(Object.keys(MASKED_EYES).sort());
    for (const id of Object.keys(MASKED_EYES)) expect(existsSync(onDisk(monsterMaskOf(id)!)), id).toBe(true);
  });

  it.each(Object.entries(MASKED_EYES))("%s: under the mask the baked pixels ARE the render's, and everywhere else they are recoloured", (id, colour) => {
    // ORIGIN: the eyes must come from the render untouched, not from a ramp
    // that happens to land near their colour; and the head beside them must not.
    const eyes = underMask(id, true), rest = underMask(id, false);
    expect(eyes.baked.length).toBeGreaterThan(40);
    expect(meanDiff(eyes.baked, eyes.render), "the eyes moved off the render's own colour").toBeLessThan(EYES_KEPT_MAX);
    expect(judge(eyes.baked, colour)!.ok, `the eyes are not ${colour}`).toBe(true);
    expect(meanDiff(rest.baked, rest.render), "the head was not recoloured").toBeGreaterThan(HELMET_RECOLOURED_MIN);
  });
});

/** HSV of the 3x3 average round a point given in the head render's 512 px, on the baked 176 square. */
function hsvAt(id: string, x: number, y: number): [number, number, number] {
  const img = png(file(`monsters/${id}/176`)), k = img.w / 512;
  const X = Math.floor(x * k), Y = Math.floor(y * k);
  let r = 0, g = 0, b = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const i = ((Y + dy) * img.w + (X + dx)) * 4;
    r += img.px[i]!; g += img.px[i + 1]!; b += img.px[i + 2]!;
  }
  r /= 9; g /= 9; b /= 9;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = d === 0 ? 0 : mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60; if (h < 0) h += 360;
  return [h, mx ? d / mx : 0, mx / 255];
}

/**
 * A glow's centre, by its glow (monsterAvatarAura.ts EYE_GLOWS): a warm one (ember, red) red to orange,
 * coloured and lit - the ramps make every head here violet or blue; the ice (2026-10-09, the lich's) a
 * near-white core gone frosty blue-cyan, brighter than any head - the ramps' violet sits at 250-290;
 * a white one near-white and brighter than any head.
 */
type Hsv = [number, number, number];
const GLOWING: Record<string, (c: Hsv) => boolean> = {
  ember: ([h, s, v]) => (h >= 340 || h <= 45) && s >= 0.3 && v >= 0.6,
  red: ([h, s, v]) => (h >= 340 || h <= 45) && s >= 0.3 && v >= 0.6,
  ice: ([h, s, v]) => h >= 170 && h <= 215 && s >= 0.1 && v >= 0.9,
  white: ([, s, v]) => s <= 0.15 && v >= 0.92,
};
const glowing = (glow: string, c: Hsv) => GLOWING[glow]!(c);

describe("the painted eyes glow where monsterArt.ts puts them (2026-10-04)", () => {
  it("every glow a monster wears has its check", () => {
    for (const e of Object.values(MONSTER_EYES)) expect(GLOWING[e.glow], e.glow).toBeDefined();
  });

  it.each(Object.entries(MONSTER_EYES))("%s", (id, e) => {
    // ORIGIN: the ramp turns these heads violet or blue, the background is
    // nowhere near the eyes, so a warm lit pixel there is the glow layer's.
    for (const [x, y] of e.eyes) expect(glowing(e.glow, hsvAt(id, x, y)), `${id} at ${x},${y}: ${hsvAt(id, x, y).map((n) => n.toFixed(2))}`).toBe(true);
  });

  it("the check fails where no eyes are painted - it is not a check nobody can fail", () => {
    for (const id of ["deathknight", "gargoyle"]) {
      for (const e of Object.values(MONSTER_EYES)) for (const [x, y] of e.eyes) expect(glowing(e.glow, hsvAt(id, x, y)), `${id} at ${x},${y} (${e.glow})`).toBe(false);
    }
  });
});

/** Mean red of the background pixels in a ring band round the corona's centre; NaN where the band has none. */
function ringRed(id: string, r: number): number {
  const img = png(file(`monsters/${id}/176`));
  const head = png(onDisk(monsterHeadOf(id)!));
  let sum = 0, n = 0;
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const u = (x + 0.5) / img.w, v = (y + 0.5) / img.h;
    if (Math.abs(Math.hypot(u - 0.5, (v - 0.4) * 1.1) - r) > 0.02) continue;
    const hx = Math.min(head.w - 1, Math.floor(u * head.w)), hy = Math.min(head.h - 1, Math.floor(v * head.h));
    if (head.px[(hy * head.w + hx) * 4 + 3]! > 0) continue;
    sum += img.px[(y * img.w + x) * 4]!; n++;
  }
  return n ? sum / n : NaN;
}

describe("the boss is painted on his own corona, and only he is", () => {
  // the ring's band against the bands just inside and outside it: a smooth
  // background is about 1 there (0.97-0.98 on the five others, 2026-10-04),
  // the corona about 1.6
  // A band with no background in it says nothing and is left out (2026-10-08): the bone golem's head fills
  // the whole square inside 0.30, so that band was an empty 0 and halved the mean - 2.33 for no ring at all
  const contrast = (id: string) => {
    const sides = [ringRed(id, 0.30), ringRed(id, 0.42)].filter((r) => !Number.isNaN(r));
    return ringRed(id, 0.36) / (sides.reduce((a, b) => a + b, 0) / sides.length);
  };
  // the boss's: the deathknight's until 2026-10-09, the lich's since (and the knight's no more - he is in the loop below)
  it("a red ring round the boss's head - the lich's", () => {
    expect(contrast("lich")).toBeGreaterThan(CORONA_MIN);
  });
  it("no ring round the others - the check can fail", () => {
    for (const id of [...MONSTER_AVATAR_ART].filter((m) => m !== "lich")) {
      expect(contrast(id), id).toBeLessThan(CORONA_MIN);
    }
  });
});
