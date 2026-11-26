import { describe, expect, it } from "vitest";
import {
  RARITY_COLOR,
  RARITY_GLOW,
  SECOND_LAYER,
  SHARDS,
  SHARD_SHAPES,
  SLOT_BASE,
  lighten,
  shardLayers,
  shardPolygon,
} from "./rarityGlow";

describe("rarityGlow — the table", () => {
  it("covers every rarity with the developer's values", () => {
    expect(Object.keys(RARITY_GLOW).sort()).toEqual(["common", "epic", "legendary", "mythical", "neutral", "rare"]);
    // Neutral is the developer's variant B for an item with no rarity — a glow
    // colour only, so the rarity colour table must not grow a "neutral" rarity.
    expect(RARITY_GLOW.neutral).toEqual({ centre: "#8d7a55", centreAlpha: 0.6, edge: "#2a2217", edgeAlpha: 0.28 });
    expect(Object.keys(RARITY_COLOR)).not.toContain("neutral");
    // Values only the developer's table has — a copy of the older RARITY_COLOR
    // (#4A90D9, #A55EEA ...) would fail here.
    expect(RARITY_GLOW.rare).toEqual({ centre: "#2b7ff5", centreAlpha: 0.82, edge: "#071a4d", edgeAlpha: 0.36 });
    expect(RARITY_GLOW.mythical.centre).toBe("#ff1f2e");
    for (const spec of Object.values(RARITY_GLOW)) {
      expect(spec.centreAlpha).toBeGreaterThan(spec.edgeAlpha);
      expect(spec.edgeAlpha).toBeGreaterThan(0); // the edge never turns transparent
      expect(spec.centreAlpha).toBeLessThanOrEqual(1);
    }
  });

  it("paints on the asset's own interior colour, not the gold-tinted one", () => {
    expect(SLOT_BASE).toBe("#101d2f");
  });

  it("lightens towards white", () => {
    expect(lighten("#000000", 0.5)).toBe("rgb(128,128,128)");
    expect(lighten("#ff1f2e", 0)).toBe("rgb(255,31,46)");
  });
});

describe("rarityGlow — the shards", () => {
  it("is the developer's 26 fixed positions at scale 0.10-0.22", () => {
    expect(SHARDS).toHaveLength(26);
    expect(SHARDS[0]).toEqual({ x: -0.71, y: -0.12, rotation: 17, scale: 0.16 });
    expect(SHARDS[25]).toEqual({ x: 0.21, y: -0.61, rotation: 116, scale: 0.19 });
    for (const s of SHARDS) {
      expect(Math.abs(s.x)).toBeLessThanOrEqual(0.72);
      expect(Math.abs(s.y)).toBeLessThanOrEqual(0.61);
      expect(s.scale).toBeGreaterThanOrEqual(0.1);
      expect(s.scale).toBeLessThanOrEqual(0.22);
    }
  });

  it("uses three irregular pentagons", () => {
    expect(SHARD_SHAPES).toHaveLength(3);
    for (const shape of SHARD_SHAPES) expect(shape).toHaveLength(5);
  });

  it("places and sizes a shard with the slot", () => {
    const at128 = shardPolygon(SHARDS[0]!, 0, 128, 128);
    const at256 = shardPolygon(SHARDS[0]!, 0, 256, 256);
    // Same shape, twice the size: every point doubles about the origin.
    at128.forEach(([x, y], i) => {
      expect(at256[i]![0]).toBeCloseTo(x * 2, 6);
      expect(at256[i]![1]).toBeCloseTo(y * 2, 6);
    });
    // Its centre sits where the developer put it: x -0.71 of the half side.
    const cx = at128.reduce((a, [x]) => a + x, 0) / at128.length;
    expect(Math.abs(cx - (64 - 0.71 * 64))).toBeLessThan(2);
  });

  it("keeps the approved shard size: the biggest is 3-6 px across at 128", () => {
    const span = (pts: [number, number][]) => {
      const xs = pts.map(([x]) => x), ys = pts.map(([, y]) => y);
      return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    };
    const biggest = Math.max(...SHARDS.map((s, i) => span(shardPolygon(s, i, 128, 128))));
    // Never a blob, never a speck the eye loses.
    expect(biggest).toBeGreaterThanOrEqual(3);
    expect(biggest).toBeLessThanOrEqual(6);
  });

  it("adds the turned, fainter second layer only from 160 px", () => {
    expect(shardLayers(128, 128)).toHaveLength(1);
    expect(shardLayers(159, 200)).toHaveLength(1);
    const two = shardLayers(160, 160);
    expect(two).toHaveLength(2);
    expect(two[1]).toEqual({ rotation: 33, alpha: SECOND_LAYER.alpha, scale: 0.8 });
    expect(two[1]!.alpha).toBeLessThan(two[0]!.alpha);
  });
});
