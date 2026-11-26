/**
 * `laterWaveHeroIds()` — the sprite-warmup prefetch hint (2026-08-29 warmUp
 * fix, see BattleSpriteScene.js's own warmChars()). Tested directly against
 * the real, current `config.dungeons` — not booting the HTTP app — so this
 * also documents exactly what the client will pre-warm for each real
 * dungeon today, and breaks loudly if a future config edit changes that in
 * a way nobody meant to (e.g. a wave now shares a config object with
 * `enemies` and the dedup silently stops working).
 */
import { describe, it, expect } from "vitest";
import { laterWaveHeroIds } from "../../src/game/dungeon-warmup";
import { DEFAULT_CONFIG } from "../../src/game/config";
// (same ../../src/game/... path either way — tests/game/ and tests/server/
// sit at the same depth relative to src/)

describe("laterWaveHeroIds", () => {
  it("returns [] for a single-wave dungeon (no stages at all)", () => {
    // Every shipped dungeon is multi-stage since the difficulty pass, so this
    // uses a literal single-wave definition rather than pinning a dungeon that
    // may gain stages later.
    const { stages: _drop, ...single } = DEFAULT_CONFIG.dungeons["nelychbo-1"]!;
    expect(laterWaveHeroIds(single)).toEqual([]);
  });

  it("returns the new monster type(s) a later wave introduces, excluding wave 1", () => {
    // nelychbo-1 (tutorial): wave1=[skeleton], wave2=[skeleton,gargoyle]
    // -> gargoyle is new; skeleton is excluded, it is already in wave 1.
    expect(laterWaveHeroIds(DEFAULT_CONFIG.dungeons["nelychbo-1"]!)).toEqual(["gargoyle"]);
  });

  it("dedupes across multiple later stages that repeat the same new monster", () => {
    // verdanthia-1: wave1=[skeleton,zombie], wave2=[witch,bonegolem,deathknight], wave3(boss)=[lich]
    // -> witch/bonegolem/deathknight/lich are new; skeleton+zombie are in wave 1.
    expect(laterWaveHeroIds(DEFAULT_CONFIG.dungeons["verdanthia-1"]!)).toEqual(["witch", "bonegolem", "deathknight", "lich"]);
  });

  it("collects distinct new ids across several later stages", () => {
    // hellvorge-1: wave1=[zombie,skeleton], wave2=[witch,zombie], wave3(boss)=[gargoyle]
    // -> witch (wave2, new) + gargoyle (wave3, new), zombie/skeleton excluded
    //    (already in wave 1), each new id listed exactly once.
    expect(laterWaveHeroIds(DEFAULT_CONFIG.dungeons["hellvorge-1"]!)).toEqual(["witch", "gargoyle"]);
  });

  it("returns [] when every later-wave monster already appears in wave 1", () => {
    expect(
      laterWaveHeroIds({
        enemies: [{ heroId: "skeleton", level: 1 }],
        stages: [[{ heroId: "skeleton", level: 2 }]],
      }),
    ).toEqual([]);
  });

  it("returns [] when there are no stages and no enemies at all", () => {
    expect(laterWaveHeroIds({ enemies: [] })).toEqual([]);
  });
});
