/**
 * The head avatar's aura: colours come from the element, the pattern from the
 * hero's own id.
 */
import { describe, it, expect } from "vitest";
import { avatarPalette, seedOf, rng } from "./heroAvatarAura";
import { ELEMENT_RAMPS } from "./combat/elementRamp";
import { avatarOf, HEAD_MASK_ART } from "./heroArt";
import { ELEMENTAL_VARIANTS } from "../../../src/game/variants";
import { DEFAULT_CONFIG } from "../../../src/game/config";

const close = (got: number[], want: string, tol: number) => {
  const w = [1, 3, 5].map((i) => parseInt(want.slice(i, i + 2), 16));
  return got.every((v, i) => Math.abs(v - w[i]!) <= tol);
};

describe("heroAvatarAura", () => {
  it("fire's background lands on the developer's picks (#8B1A14 centre, #3C0A07 corners)", () => {
    const p = avatarPalette("fire")!;
    expect(close(p.body, "#8B1A14", 8)).toBe(true);
    expect(close(p.edge, "#3C0A07", 8)).toBe(true);
  });

  it("the colours are DERIVED from the element's ramp, not written down for fire", () => {
    // A value only the ramp could produce: water's shadow and body, mixed the same way.
    const water = avatarPalette("water")!;
    const [s, b] = [ELEMENT_RAMPS.water![0], ELEMENT_RAMPS.water![1]].map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
    expect(water.body).toEqual(s!.map((v, i) => Math.round(v + (b![i]! - v) * 0.75)));
    expect(water.body).not.toEqual(avatarPalette("fire")!.body);
    expect(avatarPalette("no-such-element")).toBeNull();
  });

  it("the pattern is the hero's own: a variant and its base differ, and one id is always the same", () => {
    expect(seedOf("embersna")).not.toBe(seedOf("mesna"));
    expect(seedOf("embersna")).not.toBe(seedOf("tidebo"));
    const a = rng(seedOf("embersna")), b = rng(seedOf("embersna"));
    const seqA = Array.from({ length: 50 }, a), seqB = Array.from({ length: 50 }, b);
    expect(seqA).toEqual(seqB);
    expect(seqA.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it("the avatar is keyed by the hero's own id, and a hero without one gets null", () => {
    // mesna USED TO BE the null half of this pair - "its base does not have one
    // (yet)" - and on 2026-09-25 he joined HEAD_MASK_ART, so the pair had to be
    // made of something that is not a date. A variant and its base share the
    // head ART, because a variant draws its base's face; what differs is the
    // SEED, which the test above pins.
    expect(avatarOf("embersna")).toBe("/heroes/avatars/mesna.png?v=4");
    expect(avatarOf("mesna")).toBe("/heroes/avatars/mesna.png?v=4");
    // The null half, derived rather than named: whoever is left over once the
    // bases with a head and all their variants are taken out.
    const covered = new Set(
      [...HEAD_MASK_ART].flatMap((b) => [b, ...ELEMENTAL_VARIANTS.filter((v) => v.base === b).map((v) => v.id)]),
    );
    const without = Object.keys(DEFAULT_CONFIG.heroes).filter((id) => !covered.has(id));
    expect(without.length, "every hero has a head — the null half is untestable").toBeGreaterThan(0);
    for (const id of without) expect(avatarOf(id), `${id}`).toBeNull();
  });
});
