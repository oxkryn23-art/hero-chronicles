import { describe, expect, it } from "vitest";
import { splitByHit } from "./hitTiming";
import { NO_SCREEN, settledScreen, shownAtb, shownDeadOnScreen, shownEffects, shownHp, shownRaised, withEvents, withTurnPlayed, shownTurns, withTurnStarted } from "./screenState";

const unit = (id: string, over: Partial<{ hp: number; maxHp: number; alive: boolean; effects: string[]; atb: number }> = {}) =>
  ({ id, hp: 100, maxHp: 100, alive: true, effects: [] as string[], atb: 0, ...over });

describe("screenState", () => {
  it("a unit nothing has been shown for stands where the engine starts it until the queue has played", () => {
    // The server already says 40 HP, poisoned, dead, a half-full gauge: none of it is shown yet.
    const u = unit("ally-0", { hp: 40, alive: false, effects: ["dot-poison"], atb: 500 });
    expect(shownHp(u, NO_SCREEN, "b1", false)).toBe(100);
    expect(shownEffects(u, NO_SCREEN, "b1", false)).toEqual([]);
    expect(shownDeadOnScreen(u, NO_SCREEN, "b1", false)).toBe(false);
    expect(shownAtb(u, NO_SCREEN, "b1", false)).toBe(0);
    // ...and all of it once every beat has played
    expect(shownHp(u, NO_SCREEN, "b1", true)).toBe(40);
    expect(shownEffects(u, NO_SCREEN, "b1", true)).toEqual(["dot-poison"]);
    expect(shownDeadOnScreen(u, NO_SCREEN, "b1", true)).toBe(true);
    expect(shownAtb(u, NO_SCREEN, "b1", true)).toBe(500);
  });

  it("every HP event sets its target's bar: a hit, a DoT tick, a heal", () => {
    let s = withEvents(NO_SCREEN, "b1", [{ type: "damage", targetId: "enemy-0", hitIndex: 0, amount: 60, remainingHp: 40 }]);
    expect(shownHp(unit("enemy-0", { hp: 13 }), s, "b1", false)).toBe(40);
    s = withEvents(s, "b1", [{ type: "effect-tick", targetId: "enemy-0", effect: "dot-poison", amount: 7, remainingHp: 33 }]);
    expect(shownHp(unit("enemy-0", { hp: 13 }), s, "b1", false)).toBe(33);
    s = withEvents(s, "b1", [{ type: "heal", sourceId: "ally-1", targetId: "ally-0", amount: 20, remainingHp: 90 }]);
    expect(shownHp(unit("ally-0", { hp: 95 }), s, "b1", false)).toBe(90);
    // an event that changes nothing on screen leaves it as it is
    expect(withEvents(s, "b1", [{ type: "effect-resisted", targetId: "enemy-0", effect: "stun" }])).toBe(s);
  });

  it("a multi-hit cast moves the bar hit by hit, as the queue lands its segments", () => {
    const cast = [
      { type: "damage", targetId: "enemy-0", hitIndex: 0, amount: 30, remainingHp: 70 },
      { type: "damage", targetId: "enemy-0", hitIndex: 1, amount: 30, remainingHp: 40 },
      { type: "heal", sourceId: "ally-0", targetId: "ally-0", amount: 30, remainingHp: 80 },
    ];
    const [first, second] = splitByHit(cast);
    const afterFirst = withEvents(NO_SCREEN, "b1", first!);
    expect(shownHp(unit("enemy-0", { hp: 40 }), afterFirst, "b1", false)).toBe(70);
    expect(shownHp(unit("ally-0", { hp: 80 }), afterFirst, "b1", false)).toBe(100); // the drain lands with the last hit
    const afterSecond = withEvents(afterFirst, "b1", second!);
    expect(shownHp(unit("enemy-0", { hp: 40 }), afterSecond, "b1", false)).toBe(40);
    expect(shownHp(unit("ally-0", { hp: 80 }), afterSecond, "b1", false)).toBe(80);
  });

  it("an effect shows with the event that gave it, keeps its place when renewed, and goes with the one that took it", () => {
    const u = unit("enemy-0");
    let s = withEvents(NO_SCREEN, "b1", [{ type: "effect-applied", targetId: "enemy-0", effect: "dot-poison" }]);
    s = withEvents(s, "b1", [{ type: "effect-applied", targetId: "enemy-0", effect: "def-down" }]);
    s = withEvents(s, "b1", [{ type: "effect-applied", targetId: "enemy-0", effect: "dot-poison" }]); // renewed
    expect(shownEffects(u, s, "b1", false)).toEqual(["dot-poison", "def-down"]);
    s = withEvents(s, "b1", [{ type: "effect-expired", targetId: "enemy-0", effect: "dot-poison" }]);
    expect(shownEffects(u, s, "b1", false)).toEqual(["def-down"]);
  });

  it("a unit is shown dead from the event that killed it", () => {
    const u = unit("ally-0", { hp: 0, alive: false });
    const s = withEvents(NO_SCREEN, "b1", [{ type: "damage", targetId: "ally-0", hitIndex: 0, amount: 100, remainingHp: 0 }]);
    expect(shownDeadOnScreen(u, s, "b1", false)).toBe(false);
    expect(shownDeadOnScreen(u, withEvents(s, "b1", [{ type: "unit-defeated", unitId: "ally-0" }]), "b1", false)).toBe(true);
  });

  it("a gauge empties when its unit's turn has played; the settled screen is the server's state", () => {
    const s = settledScreen("b1", [unit("ally-0", { atb: 700, hp: 55, effects: ["atk-up"] }), unit("enemy-0", { atb: 300 })]);
    const u = unit("ally-0", { atb: 950 });
    expect(shownAtb(u, s, "b1", false)).toBe(700);
    expect(shownHp(u, s, "b1", false)).toBe(55);
    expect(shownEffects(u, s, "b1", false)).toEqual(["atk-up"]);
    expect(shownAtb(u, withTurnPlayed(s, "b1", "ally-0"), "b1", false)).toBe(0);
    expect(shownAtb(unit("enemy-0", { atb: 950 }), withTurnPlayed(s, "b1", "ally-0"), "b1", false)).toBe(300);
  });

  it("what was shown in one battle is not shown in the next", () => {
    const s = withEvents(NO_SCREEN, "b1", [{ type: "damage", targetId: "ally-0", hitIndex: 0, amount: 90, remainingHp: 10 }]);
    expect(shownHp(unit("ally-0"), s, "b2", false)).toBe(100);
    expect(withEvents(s, "b2", []).hp).toEqual({});
  });
});

// 2026-10-07: every effect pill shows the turns it has left
describe("the turns an effect has left", () => {
  const applied = (id: string, effect: string, duration: number) => ({ type: "effect-applied", targetId: id, effect, duration, sourceId: "x", value: 0.3 });
  it("start at its duration, lose one at each start of its holder's turn, and go with it", () => {
    let s = withEvents(NO_SCREEN, "b", [applied("enemy-0", "def-down", 3), applied("ally-0", "atk-up", 2)]);
    expect(shownTurns({ id: "enemy-0" }, "def-down", s, "b")).toBe(3);
    s = withTurnStarted(s, "b", "ally-0");
    expect(shownTurns({ id: "enemy-0" }, "def-down", s, "b"), "another unit's turn takes nothing").toBe(3);
    expect(shownTurns({ id: "ally-0" }, "atk-up", s, "b")).toBe(1);
    s = withTurnStarted(s, "b", "enemy-0");
    expect(shownTurns({ id: "enemy-0" }, "def-down", s, "b")).toBe(2);
    s = withEvents(s, "b", [applied("enemy-0", "def-down", 3)]);
    expect(shownTurns({ id: "enemy-0" }, "def-down", s, "b"), "renewed: its whole duration again").toBe(3);
    s = withEvents(s, "b", [{ type: "effect-expired", targetId: "enemy-0", effect: "def-down" }]);
    expect(shownTurns({ id: "enemy-0" }, "def-down", s, "b")).toBeNull();
  });

  it("are kept when the screen settles, for the effects the server still has", () => {
    let s = withEvents(NO_SCREEN, "b", [applied("enemy-0", "def-down", 2), applied("enemy-0", "stun", 1)]);
    s = settledScreen("b", [{ id: "enemy-0", hp: 50, maxHp: 100, alive: true, effects: ["def-down"] }], s);
    expect(shownTurns({ id: "enemy-0" }, "def-down", s, "b")).toBe(2);
    expect(shownTurns({ id: "enemy-0" }, "stun", s, "b"), "gone from the server, gone from the screen").toBeNull();
  });
});

describe("a revive on the screen (the lich's raising, 2026-10-09)", () => {
  it("stands the raised unit up with its new HP, no effects and no turns counted - with the cast that raised it, not before", () => {
    const dead = withEvents(NO_SCREEN, "b", [
      { type: "effect-applied", targetId: "enemy-0", effect: "dot-poison", duration: 3 },
      { type: "unit-defeated", unitId: "enemy-0" },
    ]);
    const u = { id: "enemy-0", hp: 300, maxHp: 1000, alive: true, effects: [] };
    expect(shownDeadOnScreen(u, dead, "b", false), "dead until the raising is shown").toBe(true);
    const up = withEvents(dead, "b", [{ type: "unit-revived", sourceId: "enemy-5", unitId: "enemy-0", hp: 300, maxHp: 1000 }]);
    expect(shownDeadOnScreen(u, up, "b", false)).toBe(false);
    expect(shownHp(u, up, "b", false)).toBe(300);
    expect(shownEffects(u, up, "b", false)).toEqual([]);
    expect(shownTurns(u, "dot-poison", up, "b")).toBeNull();
  });
});

describe("a raised unit stays raised on the screen (the lich, 2026-10-09)", () => {
  it("the raising is remembered through a settle, so a raised unit dead again keeps its slot in the wave", () => {
    const up = withEvents(NO_SCREEN, "b", [{ type: "unit-revived", sourceId: "enemy-5", unitId: "enemy-0", hp: 300, maxHp: 1000 }]);
    const u = { id: "enemy-0", hp: 0, maxHp: 1000, alive: false, effects: [] };
    expect(shownRaised(u, up, "b", false)).toBe(true);
    const settled = settledScreen("b", [u], up);
    expect(shownRaised(u, settled, "b", false), "kept when the screen settles").toBe(true);
    expect(shownRaised(u, settledScreen("c", [u], up), "c", false), "not into another battle").toBe(false);
    expect(shownRaised({ id: "enemy-1" }, up, "b", false), "only the one raised").toBe(false);
  });
});
