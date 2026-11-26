/**
 * A battle still being played does not tell the player its seed
 *.
 *
 * The seed is no longer a way to the salt (seed.ts), but the seed of ONE
 * battle is enough to replay that battle offline: with it and the engine a
 * player can try every move and pick the one that wins. The battle-start event
 * at the top of every log carried it, and the log is sent with every state of a
 * manual PvE battle and of casual and ranked PvP.
 *
 * A FINISHED result keeps its top-level `seed` - the battle is over, and replays
 * and the audit need it.
 */
import { describe, expect, it } from "vitest";
import { resolveManual } from "../../src/engine/manual";
import { resolveBattle } from "../../src/engine/index";
import { KNIGHT, CLERIC, ROGUE, GOBLIN } from "../../src/fixtures/heroes";
import type { BattleInput } from "../../src/types/io";

const SEED = "the-seed-of-this-one-battle-7c1e";
const INPUT: BattleInput = { allies: [KNIGHT, CLERIC, ROGUE], enemies: [GOBLIN], seed: SEED };

describe("the seed of a battle in progress", () => {
  it("is not in the state a manual battle sends while it awaits a move", () => {
    const state = resolveManual(INPUT, []);
    expect(state.status).toBe("awaiting");
    expect(JSON.stringify(state)).not.toContain(SEED);
  });

  it("is not in any event of the log", () => {
    const result = resolveBattle(INPUT);
    for (const event of result.log) expect(JSON.stringify(event), event.type).not.toContain(SEED);
  });

  it("is still on a finished result, for replays and the audit", () => {
    expect(resolveBattle(INPUT).seed).toBe(SEED);
  });
});
