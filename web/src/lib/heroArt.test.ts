import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { portraitOf, characterOf, avatarOf, avatarMaskOf, HEAD_MASK_ART, AVATAR_REV } from "./heroArt";
import { MONSTER_AVATAR_ART, monsterHeadOf } from "./monsterArt";
import { ELEMENTAL_VARIANTS } from "../../../src/game/variants";
import { DEFAULT_CONFIG } from "../../../src/game/config";

describe("heroArt", () => {
  it("resolves character paths for known ids", () => {
    // Roster unification, Phase 2 (2026-08-28): "knight"/"goblin" were pruned
    // from ART_IDS along with their removed HeroTemplate — substituted with
    // still-live ids ("skeleton"/"witch") from the same table. skeleton's
    // portrait went on 2026-10-03 (below).
    expect(characterOf("skeleton")).toBe("/heroes/characters/skeleton.png");
    expect(characterOf("witch")).toBe("/heroes/characters/witch.png");
  });
  it("returns null for an unmapped id (→ SVG placeholder fallback)", () => {
    expect(portraitOf("nope")).toBeNull();
    expect(characterOf("nope")).toBeNull();
  });
});

describe("a hero with a head avatar has no portrait, and nor does a monster", () => {
  // 2026-09-30: the eleven hero portraits were deleted. A hero's avatar is
  // drawn everywhere, and while it paints the tile is an empty frame on its
  // aura - never the old .jpg, a variant's being its base's, uncoloured.
  const dir = resolve(__dirname, "../../public/heroes/portraits");
  const heroes = [...HEAD_MASK_ART].flatMap((b) => [b, ...ELEMENTAL_VARIANTS.filter((v) => v.base === b).map((v) => v.id)]);

  it("portraitOf answers null for every hero with an avatar, base and variant", () => {
    expect(heroes.length).toBeGreaterThan(80);
    for (const id of heroes) {
      expect(avatarOf(id), `${id} has no avatar`).not.toBeNull();
      expect(portraitOf(id), `${id} still resolves a portrait`).toBeNull();
    }
  });

  it("no hero portrait file is left on disk to be served stale", () => {
    for (const base of HEAD_MASK_ART) {
      expect(existsSync(resolve(dir, `${base}.jpg`)), `portraits/${base}.jpg is still there`).toBe(false);
    }
  });

  // 2026-10-03: the six monsters got head avatars of their own (monsterArt.ts)
  // and their .jpg crops were parked in web/_legacy_prerepack/heroes/portraits/.
  it("every monster has a head render on disk, and no portrait - neither resolved nor served", () => {
    expect([...MONSTER_AVATAR_ART].sort()).toEqual(["banshee", "bonegolem", "deathknight", "gargoyle", "gravedigger", "lich", "skeleton", "witch", "zombie"]);
    for (const id of MONSTER_AVATAR_ART) {
      expect(portraitOf(id), `${id} still resolves a portrait`).toBeNull();
      expect(existsSync(resolve(dir, `${id}.jpg`)), `portraits/${id}.jpg is still there`).toBe(false);
      expect(existsSync(resolve(__dirname, "../../public" + monsterHeadOf(id)!)), `${id}'s head render`).toBe(true);
      // a monster's head is NOT on the heroes' masked path: it has no variants and no mask
      expect(avatarOf(id), id).toBeNull();
    }
    expect(monsterHeadOf("flena"), "a hero is not a monster").toBeNull();
  });
});

describe("the head avatars — the bases that have one, and nobody else", () => {
  // A head and its mask are what let a VARIANT have a correctly coloured
  // avatar at all: the head alone can only take a different backdrop. Pinned
  // here is which bases are on that path and, more importantly, that nobody
  // else was dragged onto it.
  //
  // READ OUT OF HEAD_MASK_ART, not listed. It used to name one pilot and say
  // "flena" in five places, which meant adding mesna failed this file in four
  // of them and said nothing about whether the resolver was right. Deriving it
  // means a third base tomorrow is covered by editing one line of source.
  const variantsOf = (base: string) => ELEMENTAL_VARIANTS.filter((v) => v.base === base);
  const withMask = [...HEAD_MASK_ART];

  it("names only bases whose pair is actually on disk", () => {
    // THE GUARD THE DERIVATION COSTS. Every other test here reads
    // HEAD_MASK_ART, so a base added to it by mistake becomes what they all
    // expect and none of them notices - verified by adding `dagerna` and
    // watching the rest of this file stay green. The filesystem does not care
    // what the set says: a base named here without `<id>.png` and
    // `<id>_mask.png` beside it resolves every one of its variants to a 404,
    // which is a tile with no avatar and nothing in the console.
    const dir = resolve(__dirname, "../../public/heroes/avatars");
    for (const base of HEAD_MASK_ART) {
      for (const f of [`${base}.png`, `${base}_mask.png`]) {
        expect(existsSync(resolve(dir, f)), `HEAD_MASK_ART names ${base}, but ${f} is not there`).toBe(true);
      }
    }
  });

  it("gives each of those bases AND every one of its variants a head and a mask", () => {
    expect(withMask.length, "HEAD_MASK_ART is empty — this asserts nothing").toBeGreaterThan(0);
    for (const base of withMask) {
      // DERIVED from ELEMENTAL_VARIANTS, never listed: a ninth row added
      // tomorrow is covered without editing this file, which is the difference
      // between a resolver and eight hand-written lines.
      const ids = [base, ...variantsOf(base).map((v) => v.id)];
      expect(ids.length, `${base} has no variants — the derivation is empty`).toBeGreaterThan(1);
      for (const id of ids) {
        // the head and its mask carry the SAME revision - a mask from one render
        // under a head from another is a recolour in the wrong place
        const v = AVATAR_REV[base] ? `?v=${AVATAR_REV[base]}` : "";
        expect(avatarOf(id), `${id} should have a head`).toBe(`/heroes/avatars/${base}.png${v}`);
        expect(avatarMaskOf(id), `${id} should have a mask`).toBe(`/heroes/avatars/${base}_mask.png${v}`);
      }
    }
  });

  it("leaves every other hero exactly where it was: no avatar and no mask", () => {
    // The whole roster, read out of the config and the variant table rather
    // than sampled - a base or a variant that quietly gained an avatar is the
    // failure this is for.
    const everyone = [...Object.keys(DEFAULT_CONFIG.heroes), ...ELEMENTAL_VARIANTS.map((v) => v.id)];
    const covered = new Set(withMask.flatMap((b) => [b, ...variantsOf(b).map((v) => v.id)]));
    for (const id of everyone) {
      if (covered.has(id)) continue;
      expect(avatarOf(id), `${id} must still show its portrait`).toBeNull();
      expect(avatarMaskOf(id), `${id} must have no mask`).toBeNull();
    }
    // The premise: the sweep above actually covered the roster, and it really
    // did leave somebody out - a run where EVERY id is covered would pass the
    // loop without testing the thing the loop is for.
    expect(everyone.length).toBeGreaterThan(50);
    expect(everyone.some((id) => !covered.has(id)), "every id is covered — nothing was checked").toBe(true);
  });

  it("a mask always sits beside its own head, never beside another's", () => {
    // `<art>.png` and `<art>_mask.png` are one character's pair. A head paired
    // with a different character's mask would recolour a face as a costume and
    // a costume as skin, and it would look like a shader bug.
    for (const base of withMask) {
      for (const id of [base, ...variantsOf(base).map((v) => v.id)]) {
        const head = avatarOf(id);
        const mask = avatarMaskOf(id);
        expect(mask).not.toBeNull();
        expect(head).toBe(mask!.replace("_mask.png", ".png"));
      }
    }
  });
});
