import { describe, it, expect } from "vitest";
import { UnitEffects, isBuff, isDebuff, type ActiveEffect } from "./unitEffects";

describe("UnitEffects", () => {
  it("add records a non-stackable effect at stacks=1", () => {
    const fx = new UnitEffects(1000);
    fx.add("atk-up", 3);
    expect(fx.get("atk-up")).toEqual({ key: "atk-up", turns: 3, stacks: 1 });
  });

  it("re-adding refreshes turns to the max and does NOT stack a non-stackable", () => {
    const fx = new UnitEffects(1000);
    fx.add("def-down", 2);
    fx.add("def-down", 4); // longer → wins
    fx.add("def-down", 1); // shorter → ignored
    expect(fx.get("def-down")).toEqual({ key: "def-down", turns: 4, stacks: 1 });
  });

  it("DoTs stack (capped at 99) and each stack ticks 5% max HP", () => {
    const fx = new UnitEffects(1000);
    fx.add("dot-burn", 3, 2);
    fx.add("dot-burn", 3, 1); // now 3 stacks
    expect(fx.get("dot-burn")!.stacks).toBe(3);
    expect(fx.dotDamage()).toBe(150); // 1000 * 0.05 * 3
  });

  it("dotDamage sums across multiple DoTs", () => {
    const fx = new UnitEffects(2000);
    fx.add("dot-burn", 3, 1); // 100
    fx.add("dot-poison", 3, 2); // 200
    expect(fx.dotDamage()).toBe(300);
  });

  it("tick() returns DoT damage AND decrements/expires durations", () => {
    const fx = new UnitEffects(1000);
    fx.add("dot-bleed", 1, 1);
    fx.add("atk-down", 2);
    const dot = fx.tick();
    expect(dot).toBe(50); // 1000*0.05*1, computed before decrement
    expect(fx.has("dot-bleed")).toBe(false); // expired (1 → 0)
    expect(fx.get("atk-down")!.turns).toBe(1); // 2 → 1
  });

  it("cleanse() strips debuffs but keeps buffs (heal does NOT cleanse)", () => {
    const fx = new UnitEffects(1000);
    fx.add("atk-up", 3);
    fx.add("dot-burn", 3, 2);
    fx.add("stun", 2);
    fx.cleanse();
    expect(fx.sorted().map((e) => e.key)).toEqual(["atk-up"]);
  });

  it("isStunned reflects a control effect", () => {
    const fx = new UnitEffects(1000);
    expect(fx.isStunned()).toBe(false);
    fx.add("stun", 1);
    expect(fx.isStunned()).toBe(true);
  });

  it("removeType('debuff') cleanses debuffs but keeps buffs", () => {
    const fx = new UnitEffects(1000);
    fx.add("atk-up", 3);
    fx.add("spd-down", 3);
    fx.add("dot-burn", 3);
    fx.removeType("debuff");
    expect(fx.has("atk-up")).toBe(true);
    expect(fx.has("spd-down")).toBe(false);
    expect(fx.has("dot-burn")).toBe(false);
  });

  it("sorted() puts buffs first, then debuffs, preserving insertion order within", () => {
    const fx = new UnitEffects(1000);
    fx.add("spd-down", 3);
    fx.add("atk-up", 3);
    fx.add("dot-burn", 3);
    fx.add("def-up", 3);
    expect(fx.sorted().map((e) => e.key)).toEqual(["atk-up", "def-up", "spd-down", "dot-burn"]);
  });

  it("attachBar syncs the sorted list on every change", () => {
    let last: ActiveEffect[] = [];
    const bar = { setEffects: (l: ActiveEffect[]) => (last = l) };
    const fx = new UnitEffects(1000).attachBar(bar);
    expect(last).toEqual([]);
    fx.add("atk-up", 3);
    expect(last.map((e) => e.key)).toEqual(["atk-up"]);
    fx.add("dot-burn", 3);
    expect(last.map((e) => e.key)).toEqual(["atk-up", "dot-burn"]);
    fx.clear();
    expect(last).toEqual([]);
  });

  it("isBuff / isDebuff classify keys", () => {
    expect(isBuff("atk-up")).toBe(true);
    expect(isDebuff("atk-up")).toBe(false);
    expect(isDebuff("stun")).toBe(true);
    expect(isDebuff("dot-poison")).toBe(true);
  });
});
