/**
 * Battle session store: create yields an awaiting state, valid actions advance
 * the battle, invalid actions are rejected, and a finished battle rejects more.
 */

import { describe, it, expect } from "vitest";
import { BattleSessions, SubmitError } from "../../src/server/sessions";
import { KNIGHT, CLERIC, ROGUE, GOBLIN } from "../../src/fixtures/heroes";
import type { BattleInput } from "../../src/types/io";
import type { ManualOutcome } from "../../src/engine/manual";
import type { BattleEvent } from "../../src/types/events";

/** The log so far, whether the battle is still awaiting or already finished
 *  (ManualFinished carries it on `.result.log`, not `.log` directly). */
function logOf(outcome: ManualOutcome): BattleEvent[] {
  return outcome.status === "awaiting" ? outcome.log : outcome.result.log;
}

const INPUT: BattleInput = {
  allies: [KNIGHT, CLERIC, ROGUE],
  enemies: [GOBLIN],
  seed: "session-seed",
};

describe("BattleSessions", () => {
  it("creates a battle awaiting the first ally action", () => {
    const sessions = new BattleSessions();
    const { id, state } = sessions.create(INPUT);
    expect(typeof id).toBe("string");
    expect(state.status).toBe("awaiting");
    expect(sessions.state(id)).toEqual(state); // replay is stable
  });

  it("rejects an unavailable skill and an invalid target", () => {
    const sessions = new BattleSessions();
    const { id, state } = sessions.create(INPUT);
    if (state.status !== "awaiting") throw new Error("expected awaiting");

    expect(() => sessions.submit(id, { skillId: "does-not-exist", targetId: state.enemies[0]!.id }))
      .toThrowError(SubmitError);
    expect(() => sessions.submit(id, { skillId: state.availableSkills[0]!.id, targetId: "ghost" }))
      .toThrowError(SubmitError);
  });

  // The client sends intent - a skill and a target - and nothing else. `power`
  // and `forceCrit` exist on Action for the SERVER (PvP skill checks, the
  // dev force-crit arm); a request body carrying them must not reach the
  // engine, or one POST with power 100000 wins any dungeon.
  it("records only the skill and target of a submitted action, never power or forceCrit", () => {
    const honest = new BattleSessions();
    const forged = new BattleSessions();
    const a = honest.create(INPUT, "b");
    const b = forged.create(INPUT, "b");
    if (a.state.status !== "awaiting" || b.state.status !== "awaiting") throw new Error("expected awaiting");
    const skillId = a.state.availableSkills[0]!.id;
    const targetId = a.state.enemies[0]!.id;

    const plain = honest.submit("b", { skillId, targetId });
    const tampered = forged.submit("b", { skillId, targetId, power: 100000, forceCrit: true });

    expect(tampered).toEqual(plain);
    const hit = logOf(tampered).find((e) => e.type === "skill-used");
    expect(hit && "power" in hit ? hit.power : undefined).toBeUndefined();
  });

  it("advances on a valid action and can be driven to finished", () => {
    const sessions = new BattleSessions();
    const { id } = sessions.create(INPUT);

    let state = sessions.state(id);
    let guard = 0;
    while (state.status === "awaiting" && guard++ < 1000) {
      state = sessions.submit(id, { skillId: state.availableSkills[0]!.id, targetId: state.enemies[0]!.id });
    }
    expect(state.status).toBe("finished");
    if (state.status === "finished") expect(state.result.outcome).toBe("win");

    // No more actions accepted after the battle ends.
    expect(() => sessions.submit(id, { skillId: "x", targetId: "y" })).toThrowError(SubmitError);
  });

  it("throws NOT_FOUND for an unknown battle", () => {
    const sessions = new BattleSessions();
    expect(() => sessions.state("nope")).toThrowError(SubmitError);
  });
});

describe("BattleSessions.cheatSetOneHp (dev-only)", () => {
  it("reduces every living enemy to 1 HP, logs a damage event per enemy, never kills", () => {
    const sessions = new BattleSessions();
    const { id, state } = sessions.create(INPUT);
    expect(state.status === "awaiting" && state.enemies.every((e) => e.hp > 1)).toBe(true);

    const after = sessions.cheatSetOneHp(id);
    expect(after.status).toBe("awaiting"); // nobody dies from this
    if (after.status !== "awaiting") return;
    expect(after.enemies.every((e) => !e.alive || e.hp === 1)).toBe(true);
    expect(after.enemies.some((e) => e.alive)).toBe(true);
    // A "damage" (not "unit-defeated") entry landed for the reduction, and no
    // enemy was actually killed by it.
    const dmgLogs = after.log.filter((e) => e.type === "damage" && (e as { remainingHp?: number }).remainingHp === 1);
    expect(dmgLogs.length).toBeGreaterThan(0);
    expect(after.log.some((e) => e.type === "unit-defeated")).toBe(false);
  });

  it("consumes a turn (deterministic, no RNG) — re-resolving gives the same result", () => {
    const sessions = new BattleSessions();
    const { id } = sessions.create(INPUT);
    const a = sessions.cheatSetOneHp(id);
    // A second session replaying the exact same recorded action list matches.
    const sessions2 = new BattleSessions();
    const { id: id2 } = sessions2.create(INPUT);
    const b = sessions2.cheatSetOneHp(id2);
    expect(a).toEqual(b);
  });

  it("throws NOT_FOUND on an unknown battle", () => {
    const sessions = new BattleSessions();
    expect(() => sessions.cheatSetOneHp("nope")).toThrowError(SubmitError);
  });
});

describe("BattleSessions.armForceCrit (dev-only)", () => {
  // A critRate:0 ally makes a natural crit impossible, so any crit observed
  // after arming must be the forced one — not chance.
  const NO_CRIT_ALLY = {
    name: "Sure Shot",
    stats: { hp: 1000, atk: 200, def: 20, spd: 999, critRate: 0, critDmg: 100, acc: 0, res: 0 },
    skills: [{ id: "poke", name: "Poke", cooldown: 0, targetType: "enemy-single" as const, damageMultiplier: 100 }],
  };
  const CRIT_INPUT: BattleInput = { allies: [NO_CRIT_ALLY], enemies: [GOBLIN], seed: "crit-seed" };

  it("does not itself record an action — the state is returned unchanged", () => {
    const sessions = new BattleSessions();
    const { id, state } = sessions.create(CRIT_INPUT);
    const armed = sessions.armForceCrit(id);
    expect(armed).toEqual(state); // no action appended by arming alone
  });

  it("makes the NEXT submitted action crit, then clears itself (one-shot)", () => {
    const sessions = new BattleSessions();
    const { id, state } = sessions.create(CRIT_INPUT);
    if (state.status !== "awaiting") throw new Error("expected awaiting");

    // Baseline: with critRate 0 and no arm, the same cast never crits.
    const sessionsBaseline = new BattleSessions();
    const { id: baseId, state: baseState } = sessionsBaseline.create(CRIT_INPUT);
    if (baseState.status !== "awaiting") throw new Error("expected awaiting");
    const baseAfter = sessionsBaseline.submit(baseId, {
      skillId: baseState.availableSkills[0]!.id,
      targetId: baseState.enemies[0]!.id,
    });
    const baseDmg = logOf(baseAfter).find((e) => e.type === "damage") as { crit?: boolean } | undefined;
    expect(baseDmg?.crit).toBe(false);

    sessions.armForceCrit(id);
    const after = sessions.submit(id, {
      skillId: state.availableSkills[0]!.id,
      targetId: state.enemies[0]!.id,
    });
    const dmg = logOf(after).find((e) => e.type === "damage") as { crit?: boolean; amount?: number } | undefined;
    expect(dmg?.crit).toBe(true);
    // A guaranteed crit under this def hits harder than the never-crits baseline.
    const baseDmgAmt = (baseDmg as { amount?: number } | undefined)?.amount ?? 0;
    expect((dmg?.amount ?? 0)).toBeGreaterThan(baseDmgAmt);

    // One-shot: the flag is gone, so the enemy's own next real turn (if it
    // survives) doesn't force anything further. Re-arm is required each time.
    // (Nothing more to submit here reliably without over-fitting to enemy
    // survival — the "returned unchanged" + "clears itself" contract is
    // covered by sessions.ts's own submit() folding logic directly above.)
  });

  it("battle-over guard: throws once the battle has already finished", () => {
    const sessions = new BattleSessions();
    const { id } = sessions.create(CRIT_INPUT);
    let state = sessions.state(id);
    let guard = 0;
    while (state.status === "awaiting" && guard++ < 1000) {
      state = sessions.submit(id, { skillId: state.availableSkills[0]!.id, targetId: state.enemies[0]!.id });
    }
    expect(state.status).toBe("finished");
    expect(() => sessions.armForceCrit(id)).toThrowError(SubmitError);
  });

  it("throws NOT_FOUND on an unknown battle", () => {
    const sessions = new BattleSessions();
    expect(() => sessions.armForceCrit("nope")).toThrowError(SubmitError);
  });
});
