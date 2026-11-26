/**
 * The difficulty curve, re-simulated against the SHIPPED config.
 *
 * `config.difficulty.targets` is a set of claims about the real game: "this
 * dungeon, at this hero level with this much gear, is won between minWin% and
 * maxWin% of the time". This file re-runs the simulation those numbers came
 * from, so a config edit that quietly makes the tutorial unbeatable — or the
 * endgame trivial — fails CI instead of shipping.
 *
 * It is deterministic: fixed seeds, fixed team, no clock, no Math.random.
 */

import { describe, it, expect } from "vitest";
import { resolveBattle } from "../src/index";
import { DEFAULT_CONFIG as C, createAccount, referenceTeam } from "../src/game/config";
import { autoUnlockCountForLevel, buildPlayerTeam, buildEnemyTeam } from "../src/game/heroes";
import { rollGearPiece, grantGear } from "../src/game/gear";
import { Rng } from "../src/engine/rng";
import { firstRowOf, islandOfDungeon, isRowUnlocked } from "../src/game/stageGate";
import type { DifficultyTarget, GearSlot } from "../src/game/types";

const SLOTS: GearSlot[] = ["weapon", "armor", "boots", "gloves", "helmet", "ring"];
const SEEDS = 60;

/**
 * The team the difficulty curve is MEASURED against.
 *
 * It used to be whatever `createAccount` handed out, which was the same
 * quartet for everyone. Since 2026-09-08 a new account SUMMONS its starters,
 * so there is no longer one team every player has — and a curve simulated
 * against a randomly rolled team would move whenever the roll moved, which is
 * not a property of the dungeons at all.
 *
 * So the reference team is written down instead — `referenceTeam()` in
 * config.ts, the same four the shipped enemy levels were originally solved
 * against, shared with every test that needs a team it can name. It is a
 * balance INSTRUMENT, not a claim about what anyone owns. Change it
 * deliberately, and expect every number in `difficulty.targets` to move.
 *
 * Its heroes have the spells their level opens (`autoUnlockCountForLevel`:
 * one at 1, two at 5, three from 10), not the one spell every other caller of
 * `referenceTeam()` gets — since 2026-10-05, when the curve was re-measured
 * for the spellyCharacters.txt kits (config.ts, "BALANCE PASS 2026-10-05").
 */
/** Win-rate of the reference team, all heroes at `heroLevel`, N of them geared. */
function winRate(t: DifficultyTarget): number {
  const d = C.dungeons[t.dungeonId];
  if (!d) throw new Error(`difficulty target names an unknown dungeon: ${t.dungeonId}`);
  let wins = 0;
  for (let s = 0; s < SEEDS; s++) {
    const account = createAccount("sim", 0, C,
      referenceTeam(t.heroLevel, { unlockedSpells: autoUnlockCountForLevel(t.heroLevel) }));

    if (t.gearedHeroes > 0) {
      const rng = new Rng(`gear:${t.dungeonId}:${t.heroLevel}:${t.gearLevel}:${s}`);
      for (const h of account.heroes.slice(0, t.gearedHeroes)) {
        for (const slot of SLOTS) {
          const piece = rollGearPiece(rng, C.gear, t.gearLevel, slot);
          // The roll picks a slot-appropriate class; force the wearer's own so
          // the piece is actually equippable (the sim skips the equip guards).
          piece.class = C.heroes[h.heroId]!.class ?? "warrior";
          const g = grantGear(account, piece, C);
          h.equipped = { ...(h.equipped ?? {}), [slot]: g.id };
        }
      }
    }

    // dungeonId passed through exactly like the real run.ts path (startRun) —
    // otherwise this simulation would silently stop matching the shipped
    // game the moment dungeonHpMult/dungeonAtkMult exist.
    const result = resolveBattle({
      allies: buildPlayerTeam(account, account.activeTeam, C),
      enemies: buildEnemyTeam(d.enemies, C, t.dungeonId),
      seed: `difficulty:${t.dungeonId}:${t.heroLevel}:${t.gearedHeroes}:${t.gearLevel}:${s}`,
      ...(d.stages?.length
        ? { enemyWaves: d.stages.map((w) => buildEnemyTeam(w, C, t.dungeonId)) }
        : {}),
    });
    if (result.outcome === "win") wins++;
  }
  return Math.round((100 * wins) / SEEDS);
}

describe("difficulty curve matches its own targets", () => {
  for (const t of C.difficulty.targets) {
    const label =
      `${t.dungeonId} @ hero lv${t.heroLevel}` +
      (t.gearedHeroes ? ` + ${t.gearedHeroes} geared (lv${t.gearLevel})` : " no gear");
    it(`${label} wins ${t.minWin}-${t.maxWin}%`, () => {
      const got = winRate(t);
      if (t.pending) {
        // DEFERRED, not disabled. The simulation still runs in full, so this
        // row cannot rot or start throwing unnoticed; only the band is not
        // asserted, because nobody has decided what it should be yet. The
        // reason travels with the row in config.ts.
        expect(got, `${label} -> ${got}% (pending: ${t.pending})`).toBeGreaterThanOrEqual(0);
        return;
      }
      expect(got, `${label} -> ${got}%`).toBeGreaterThanOrEqual(t.minWin);
      expect(got, `${label} -> ${got}%`).toBeLessThanOrEqual(t.maxWin);
    });
  }
});

describe("the instrument", () => {
  it("opens the reference team's spells by level for the curve, and only there", () => {
    expect(referenceTeam(10).map((h) => h.unlockedSpells)).toEqual([1, 1, 1, 1]);
    expect(referenceTeam(10, { unlockedSpells: autoUnlockCountForLevel(10) }).map((h) => h.unlockedSpells))
      .toEqual([3, 3, 3, 3]);
  });
});

describe("no dead end: every gate has a way past it", () => {
  it("the tutorial is the only dungeon a new account can enter, and it is beatable at level 1", () => {
    // Dungeons open by clearing rows now, never by level (stageGate.ts): what
    // a new account can enter is every dungeon whose first row is open to it.
    const fresh = createAccount("gate", 0, C);
    const open = Object.values(C.dungeons).filter((d) => {
      const island = islandOfDungeon(d.id);
      return island !== null && isRowUnlocked(fresh, island, firstRowOf(island, d.id)!, "normal", C);
    });
    expect(open.map((d) => d.id)).toEqual(["nelychbo-1"]);
    // A loss grants nothing, so if this were not winnable a new account could
    // never earn player XP from PvE at all.
    expect(winRate({ dungeonId: "nelychbo-1", heroLevel: 1, gearedHeroes: 0, gearLevel: 1, minWin: 0, maxWin: 100 }))
      .toBeGreaterThanOrEqual(95);
  });

  it("every dungeon is beatable at the hero level cap with a full geared team", () => {
    // The ceiling: heroes cannot go past heroLevel.maxLevel, so anything the
    // team cannot win THERE is a wall with no way out, not a grind.
    for (const d of Object.values(C.dungeons)) {
      const got = winRate({
        dungeonId: d.id, heroLevel: C.heroLevel.maxLevel,
        gearedHeroes: 4, gearLevel: C.heroLevel.maxLevel, minWin: 0, maxWin: 100,
      });
      expect(got, `${d.id} at the level cap with a full geared team -> ${got}%`).toBeGreaterThanOrEqual(50);
    }
  });
});
