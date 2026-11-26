/**
 * The engine version stamped into every battle log, and the guard that makes
 * forgetting to bump it impossible.
 *
 * A stored battle (a replay, the audit trail's seed + actions) only reproduces
 * its log under the rules that produced it. `battle-start` carries
 * ENGINE_VERSION so a stored log says which rules those were. The golden test
 * below pins one fixed battle's log per version: change what the engine does
 * for the same input and the hash moves, so the test fails until the version
 * is bumped and the new hash is pinned beside it.
 *
 * The golden battle is built INLINE, not from src/fixtures: a kit edit is a
 * config change, not an engine change, and must not move this hash.
 *
 * Since version 10 the golden enemies are a boss wave (`boss: true`), so the
 * hash also guards boss resistance; rows 1-9 were pinned without it.
 *
 * Since version 12 the Warden's Bash carries a bare debuff (`elementDefault`),
 * cast by the ice Warden and by the earth Bulwark, so the hash also guards
 * the element table (src/engine/elementEffects.ts) - version 12 changed
 * earth's entry, and the battle as it stood never cast one. Rows 1-11 were
 * pinned without it.
 *
 * Since version 13 the Warden carries a revive (`revivePct`) and casts it once
 * an ally of his has fallen - on both sides, so the hash also guards the revive. Rows 1-12
 * were pinned without it.
 *
 * Version 14 added rounds and the Arena's blessings. The golden battle has no
 * minigames, so under 14 it is version 13's log with only the stamp changed
 * (asserted below); the Arena path has its own pinned battle, GOLDEN_ARENA.
 *
 * Version 15 narrowed the revive to the CURRENT wave's fallen. The golden
 * battle has one wave, so every fallen unit is this wave's and its events are
 * those of 14: row 15 differs by the version stamp alone. The narrowing itself
 * is held by tests/engine/revive.test.ts.
 *
 * Version 16 added `alliesFirst` (round 1 every ally, then every enemy). The
 * golden battle does not set it, so row 16 differs by the version stamp alone
 * (asserted below); the opening itself is held by
 * tests/engine/alliesFirst.test.ts.
 *
 * Version 18 moved the Arena's minigames from every 4th round to every 3rd.
 * Only GOLDEN_ARENA moves; the plain golden battle and the sudden-death one
 * differ by the version stamp alone (asserted below).
 */

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { resolveBattle } from "../../src/engine/index";
import { resolveManual } from "../../src/engine/manual";
import { ENGINE_VERSION } from "../../src/engine/version";
import type { HeroConfig } from "../../src/types/entities";
import type { BattleEvent } from "../../src/types/events";
import type { BattleInput } from "../../src/types/io";

/**
 * Log hash of the golden battle, per engine version. A new version adds a row;
 * old rows stay, so the history of what each version produced is kept.
 */
const GOLDEN: Record<number, string> = {
  1: "f5aa49fd53eb2fbc85609406a0d207a2d919ad6bf8608264185288ef812af1fc",
  2: "65f4360e17f224c3b1ac289399b3a317a2e5e82d4a7117537a5f9a1e4428a5d1",
  3: "33a1f50817642a6ac2dcf1bdfdee9d2ecd198b2cae8231f187330f5c8dd4ee31",
  4: "c49968c01685800f9221f7ca89e6ef7d94cac4b472a8c3364ac3c5beee00d978",
  5: "0af55e2a950eb740c35b36b875f2d6209964f4050e1fda94232c0d678d0e347b",
  6: "e5bf525726f773d8d0ce6f30701c8dafbb1644259d5e0a6ac9852c853d4a8fe2",
  7: "b1947c6288bc91b930166f4f6e7a389bfe431ee5a3c4cecbbcd3cbad8a254fcc",
  8: "665732ff67e8dab1f79032103a3538d768ffc95961aaf0421c0de5500acca528",
  9: "794aa692b401862322cce8887322a278f9563baa4b80dc5d71840b6ac53e179b",
  10: "0fb13f84f5482fccbc25a340cbc2539ba646a66585cb97b261df52e294686c9a",
  11: "359d6425a6e407926c4f892062d642df197bed726571b04a3deba438038b710f",
  12: "e36f1d962ea16bbed6b26d01503e97d4b1cd665cb9d17047946b01cba35b864d",
  13: "f76dc641ead99f1119b8930053c9aeea92b58f70b56843dd9bb6ba84deae42a7",
  14: "d14049ea9516cc33bad42114df13aee00b5ea9eeff2d6b1f89db133a9b7e7a9c",
  15: "1cc9b445ce18770ad4d261f65ee1718c2ccd011c77af31d4377659a0246c1b84",
  16: "9a6aa591763110d6f0f32dc64163a87200cab072e192760ff3af452aac51019c",
  17: "d1aad297fa15305e79078d864bf091607372cf6e96e11ade9a02052c9dd178bc",
  18: "1bc62e9fbf1cbd98971f1a2bc677836a391d4af70b89637a136f4b3db3ce7c5f",
};

/**
 * The golden battle played as an Arena battle (rounds + minigames), per engine
 * version since 14: each minigame gives one side a blessing, in turn, so the
 * hash guards the round clock, the blessings' damage and SPD, and their expiry.
 */
const GOLDEN_ARENA: Record<number, string> = {
  14: "af4e5dea73ee9e0ebf755f5477c63ea5b0116db7656d15d6733cc9d2d0964c71",
  15: "4ab7fc50702871d9898eb7c6d501adfb6945a7c55802ec6bb27aaacd2c883949",
  16: "9b26d733103851f21f1350cbcd565a94ed5089909d09a2e9863dee0ae205776c",
  17: "bf79763dc3993f96fedc8a3872c9b237c73e9849b7b051e0bce2c7e89c395e61",
  18: "2eec7b41c172171dc84d3b761d2e0056188a9c63e421f689d1927677a3a7aa52",
};

/**
 * The golden battle under the Arena's sudden death from its 6th unit-turn
 * (src/engine/suddenDeath.ts), per engine version since 17: the hash guards
 * the damage's growth, the halved heals, and the cap decided by the HP left.
 */
const GOLDEN_SUDDEN: Record<number, string> = {
  17: "9322745f5bd21b715081bfa2b78479294c36d2ca6e04a1bf1d63a96bce3afa1f",
  18: "6d49e0a97e658fd348ba2a0ee1836bbfb454d6b4c43b520e8cd93e76ebeddfb2",
};

const base = { def: 40, spd: 100, critRate: 30, critDmg: 50, acc: 0, res: 0 };

const BRAWLER: HeroConfig = {
  name: "Brawler",
  element: "fire",
  stats: { ...base, hp: 1400, atk: 110, spd: 104 },
  skills: [
    { id: "g.combo", name: "Combo", cooldown: 0, targetType: "enemy-single", damageMultiplier: 60, hits: 2 },
    {
      id: "g.daze", name: "Daze", cooldown: 3, targetType: "enemy-single", damageMultiplier: 120,
      effects: [{ type: "stun", duration: 1, chance: 100, apply: "primary-target" }],
      auto: { priority: 20 },
    },
  ],
};

const MEDIC: HeroConfig = {
  name: "Medic",
  element: "light",
  stats: { ...base, hp: 1200, atk: 80, spd: 96 },
  skills: [
    { id: "g.zap", name: "Zap", cooldown: 0, targetType: "enemy-single", damageMultiplier: 90 },
    { id: "g.mend", name: "Mend", cooldown: 2, targetType: "ally-single", healMultiplier: 25, auto: { priority: 15 } },
    {
      id: "g.rally", name: "Rally", cooldown: 3, targetType: "all-allies",
      effects: [{ type: "atk-up", duration: 2, value: 30, chance: 100, apply: "all-allies" }],
      auto: { priority: 20 },
    },
  ],
};

const WARDEN: HeroConfig = {
  name: "Warden",
  element: "ice",
  stats: { ...base, hp: 1800, atk: 70, def: 70, spd: 90 },
  skills: [
    {
      id: "g.bash", name: "Bash", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
      effects: [{ type: "def-down", elementDefault: true, duration: 2, value: 30, chance: 50, apply: "primary-target" }],
    },
    {
      id: "g.wall", name: "Wall", cooldown: 3, targetType: "self",
      effects: [{ type: "def-up", duration: 2, value: 30, chance: 100, apply: "self" }],
      auto: { priority: 20 },
    },
    {
      id: "g.raise", name: "Raise", cooldown: 4, targetType: "self", revivePct: 30,
      auto: { priority: 30, useWhen: [{ kind: "fallen-allies-at-least", n: 1 }] },
    },
  ],
};

const HEXER: HeroConfig = {
  name: "Hexer",
  element: "dark",
  stats: { ...base, hp: 1300, atk: 95, spd: 98 },
  skills: [
    {
      id: "g.miasma", name: "Miasma", cooldown: 0, targetType: "all-enemies", damageMultiplier: 50,
      effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 60, apply: "all-enemies" }],
    },
    {
      id: "g.wither", name: "Wither", cooldown: 2, targetType: "enemy-single", damageMultiplier: 110,
      effects: [{ type: "def-down", duration: 2, value: 30, chance: 75, apply: "primary-target" }],
      auto: { priority: 20 },
    },
  ],
};

function goldenInput(): BattleInput {
  return {
    allies: [BRAWLER, MEDIC, WARDEN],
    enemies: [
      { ...HEXER, boss: true },
      { ...BRAWLER, name: "Rival", boss: true },
      { ...WARDEN, name: "Bulwark", element: "earth", boss: true },
    ],
    seed: "engine-version-golden",
  };
}

/** Minigame n: fury, bulwark, haste in turn, to the ally side on odd n and the enemy side on even. */
const arenaGrants = (n: number) =>
  [{ side: n % 2 === 1 ? ("ally" as const) : ("enemy" as const), id: (["fury", "bulwark", "haste"] as const)[(n - 1) % 3]! }];

const hashOf = (log: BattleEvent[]) => createHash("sha256").update(JSON.stringify(log)).digest("hex");

describe("engine version", () => {
  it("stamps ENGINE_VERSION on battle-start (auto battles)", () => {
    const start = resolveBattle(goldenInput()).log[0]!;
    expect(start.type).toBe("battle-start");
    expect(start).toHaveProperty("engineVersion", ENGINE_VERSION);
  });

  it("stamps ENGINE_VERSION on battle-start (manual battles)", () => {
    const out = resolveManual(goldenInput(), []);
    // No actions recorded: it stops at the first ally turn, before anything else.
    if (out.status !== "awaiting") throw new Error("expected the manual battle to wait for the player");
    const start = out.log[0]!;
    expect(start.type).toBe("battle-start");
    expect(start).toHaveProperty("engineVersion", ENGINE_VERSION);
  });

  it("the golden battle exercises every mechanic the hash is meant to guard", () => {
    const log = resolveBattle(goldenInput()).log;
    const has = (pred: (e: BattleEvent) => boolean) => log.some(pred);
    expect(has((e) => e.type === "damage" && e.hitIndex === 1)).toBe(true); // multi-hit
    expect(has((e) => e.type === "damage" && e.crit)).toBe(true);
    expect(has((e) => e.type === "heal")).toBe(true);
    expect(has((e) => e.type === "effect-tick")).toBe(true); // DoT
    expect(has((e) => e.type === "effect-resisted")).toBe(true);
    expect(has((e) => e.type === "turn-skipped")).toBe(true); // stun
    // A 100%-chance stun is resisted only by a boss: boss resistance ran.
    expect(has((e) => e.type === "effect-resisted" && e.effect === "stun")).toBe(true);
    expect(has((e) => e.type === "effect-applied" && e.effect === "atk-up")).toBe(true);
    // The element table: the ice Warden's bare debuff is spd-down, the earth
    // Bulwark's a draw of def-down or spd-down.
    expect(has((e) => e.type === "effect-applied" && e.sourceId === "ally-2" && e.effect === "spd-down")).toBe(true);
    expect(has((e) => e.type === "effect-applied" && e.sourceId === "enemy-2" && ["def-down", "spd-down"].includes(e.effect))).toBe(true);
    expect(has((e) => e.type === "unit-defeated")).toBe(true);
    expect(has((e) => e.type === "unit-revived")).toBe(true); // revive, since version 13
  });

  it("leaves a battle without minigames as version 13 played it - only the stamp moves", () => {
    const log = resolveBattle(goldenInput()).log.map((e) => (e.type === "battle-start" ? { ...e, engineVersion: 13 } : e));
    expect(hashOf(log)).toBe(GOLDEN[13]);
  });

  it("leaves a battle without alliesFirst as version 15 played it - only the stamp moves", () => {
    const log = resolveBattle(goldenInput()).log.map((e) => (e.type === "battle-start" ? { ...e, engineVersion: 15 } : e));
    expect(hashOf(log)).toBe(GOLDEN[15]);
  });

  it("leaves a battle without suddenDeath as version 16 played it - only the stamp moves", () => {
    const log = resolveBattle(goldenInput()).log.map((e) => (e.type === "battle-start" ? { ...e, engineVersion: 16 } : e));
    expect(hashOf(log)).toBe(GOLDEN[16]);
  });

  it("leaves a battle without minigames as version 17 played it - only the stamp moves", () => {
    const stamp = (l: BattleEvent[]) => l.map((e) => (e.type === "battle-start" ? { ...e, engineVersion: 17 } : e));
    expect(hashOf(stamp(resolveBattle(goldenInput()).log))).toBe(GOLDEN[17]);
    const sudden = { ...goldenInput(), suddenDeath: { afterTurns: 5, damageStepPct: 10, healPct: 50 } };
    expect(hashOf(stamp(resolveBattle(sudden).log))).toBe(GOLDEN_SUDDEN[17]);
    // and the Arena's battle is another one: the round clock did move
    const arena = resolveBattle(goldenInput(), undefined, { minigame: arenaGrants }).log;
    expect(hashOf(stamp(arena))).not.toBe(GOLDEN_ARENA[17]);
    expect(arena.filter((e) => e.type === "minigame").map((e) => (e as { round: number }).round).slice(0, 2)).toEqual([3, 6]);
  });

  it("pins the golden sudden-death battle's log for this version", () => {
    const pinned = GOLDEN_SUDDEN[ENGINE_VERSION];
    expect(pinned, `no golden sudden-death hash pinned for ENGINE_VERSION ${ENGINE_VERSION}`).toBeDefined();
    const input = { ...goldenInput(), suddenDeath: { afterTurns: 5, damageStepPct: 10, healPct: 50 } };
    const plain = resolveBattle(goldenInput()).log;
    const log = resolveBattle(input).log;
    // the first five unit-turns are the plain battle's, event for event
    const upTo = (l: BattleEvent[]) => l.filter((e) => !("turn" in e) || (e as { turn: number }).turn <= 5);
    expect(upTo(log)).toEqual(upTo(plain));
    expect(hashOf(log), "sudden death's output changed: bump ENGINE_VERSION and pin the new hash").toBe(pinned);
  });

  it("pins the golden Arena battle's log for this version", () => {
    const pinned = GOLDEN_ARENA[ENGINE_VERSION];
    expect(pinned, `no golden Arena hash pinned for ENGINE_VERSION ${ENGINE_VERSION}`).toBeDefined();
    const log = resolveBattle(goldenInput(), undefined, { minigame: arenaGrants }).log;
    const has = (pred: (e: BattleEvent) => boolean) => log.some(pred);
    for (const id of ["fury", "bulwark", "haste"]) expect(has((e) => e.type === "blessing-applied" && e.blessing === id)).toBe(true);
    expect(has((e) => e.type === "blessing-expired")).toBe(true);
    expect(hashOf(log), "the Arena path's output changed: bump ENGINE_VERSION and pin the new hash").toBe(pinned);
  });

  it("pins the golden battle's log for this version — bump ENGINE_VERSION when engine output changes", () => {
    const pinned = GOLDEN[ENGINE_VERSION];
    expect(pinned, `no golden hash pinned for ENGINE_VERSION ${ENGINE_VERSION}`).toBeDefined();
    expect(
      hashOf(resolveBattle(goldenInput()).log),
      "the engine's output changed: bump ENGINE_VERSION in src/engine/version.ts and pin the new hash here",
    ).toBe(pinned);
  });
});
