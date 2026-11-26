import { describe, expect, it } from "vitest";
import { addFloater, CRIT_FLOAT_MS, FLOAT_MS, floaterFor, pruneFloaters, type Floater } from "./floaters";

const tick = (targetId: string, amount: number) => ({ type: "effect-tick", targetId, effect: "dot-poison", amount });
const hit = (targetId: string, amount: number, crit = false) => ({ type: "damage", targetId, amount, crit });

describe("floaters", () => {
  it("reads damage, DoT ticks and heals; nothing else has a number", () => {
    expect(floaterFor(hit("e0", 12), 1)).toMatchObject({ id: "e0", text: "-12", kind: "dmg", crit: false, lifeMs: FLOAT_MS });
    expect(floaterFor(hit("e0", 40, true), 2)).toMatchObject({ kind: "dmg", crit: true, lifeMs: CRIT_FLOAT_MS });
    expect(floaterFor(tick("e0", 7), 3)).toMatchObject({ text: "-7", kind: "dot", crit: false });
    expect(floaterFor({ type: "heal", targetId: "a0", amount: 30 }, 4)).toMatchObject({ text: "+30", kind: "heal" });
    expect(floaterFor({ type: "effect-applied", targetId: "e0" }, 5)).toBeNull();
  });

  it("two DoT ticks on one unit and a hit on another: three floaters, the same-unit pair in separate lanes", () => {
    let list: Floater[] = [];
    list = addFloater(list, floaterFor(tick("e0", 7), 1)!, 0);
    list = addFloater(list, floaterFor(tick("e0", 9), 2)!, 90);
    list = addFloater(list, floaterFor(hit("e1", 34), 3)!, 120);
    expect(list.map((f) => [f.id, f.text, f.lane])).toEqual([
      ["e0", "-7", 0],
      ["e0", "-9", 1],
      ["e1", "-34", 0],
    ]);
  });

  it("keeps every floater for its whole float, then drops it", () => {
    let list: Floater[] = [];
    list = addFloater(list, floaterFor(hit("e0", 12), 1)!, 0);
    list = addFloater(list, floaterFor(hit("e1", 50, true), 2)!, 0);
    expect(pruneFloaters(list, FLOAT_MS - 1)).toHaveLength(2);
    expect(pruneFloaters(list, FLOAT_MS).map((f) => f.text)).toEqual(["-50"]); // the crit floats longer
    expect(pruneFloaters(list, CRIT_FLOAT_MS)).toHaveLength(0);
  });

  it("reuses a lane once its floater is gone", () => {
    let list: Floater[] = [];
    list = addFloater(list, floaterFor(tick("e0", 7), 1)!, 0);
    list = addFloater(list, floaterFor(tick("e0", 9), 2)!, 100);
    list = addFloater(list, floaterFor(tick("e0", 5), 3)!, FLOAT_MS + 10); // the lane-0 one has finished
    expect(list.map((f) => [f.text, f.lane])).toEqual([["-9", 1], ["-5", 0]]);
  });
});
