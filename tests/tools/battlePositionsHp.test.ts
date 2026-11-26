/**
 * tools/battle_positions/record.cjs --hp - records the HP bars and the
 * damage/heal numbers of a real battle, frame by frame, and says whether
 * every bar moved together with a number and ended on the server's HP. It
 * is how the 2026-10-05 HP bar fix was verified; kept so the next change to
 * the battle's bars can be checked the same way.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
type Row = [number, string, string, string | null];
const rec = require("../../tools/battle_positions/record.cjs") as {
  parseArgs: (argv: string[]) => { hp: boolean; width: number; height: number; phone: boolean };
  hpSample: (doc: unknown, mem: { last: Map<string, string | null>; seen: WeakSet<object> }, t: number, out: Row[]) => void;
  summariseHp: (rows: Row[], final: [string, number, number][]) => {
    changes: number; withNumber: number; withoutNumber: Row[]; endMatchesServer: boolean;
  };
  recorderScript: (hp: boolean) => string;
};

/** The two DOM shapes hpSample reads: a fighter, its bar's fill, its numbers. */
function fighter(id: string, width: string, floaters: string[]) {
  const span = { style: { width } };
  const fl = floaters.map((textContent) => ({ textContent }));
  return {
    dataset: { unitId: id },
    span, fl,
    querySelector: (sel: string) => (sel === ".hpbar span" ? span : null),
    querySelectorAll: (sel: string) => (sel === ".floater" ? fl : []),
  };
}
const docOf = (fighters: ReturnType<typeof fighter>[]) => ({
  querySelectorAll: (sel: string) => (sel === ".fighter[data-unit-id]" ? fighters : []),
});

describe("record.cjs --size / --phone", () => {
  it("plays at 1600x900 unless a size is given, and as a phone only when asked", () => {
    expect(rec.parseArgs(["--out", "x"])).toMatchObject({ width: 1600, height: 900, phone: false });
    expect(rec.parseArgs(["--out", "x", "--size", "2560x1440", "--phone"])).toMatchObject({ width: 2560, height: 1440, phone: true });
    expect(() => rec.parseArgs(["--out", "x", "--size", "big"])).toThrow(/WIDTHxHEIGHT/);
  });
});

describe("record.cjs --hp", () => {
  it("is off unless asked for, and only then is the HP sampler in the page script", () => {
    expect(rec.parseArgs(["--out", "x"]).hp).toBe(false);
    expect(rec.parseArgs(["--out", "x", "--hp"]).hp).toBe(true);
    expect(rec.recorderScript(false)).not.toContain("__hpRec");
    expect(rec.recorderScript(true)).toContain("__hpRec");
  });

  it("records a bar only when it changes, and every number once, when it is born", () => {
    const a = fighter("enemy-0", "100%", []);
    const doc = docOf([a]);
    const mem = { last: new Map<string, string | null>(), seen: new WeakSet<object>() };
    const out: Row[] = [];
    rec.hpSample(doc, mem, 0, out);
    rec.hpSample(doc, mem, 16, out); // nothing changed
    a.span.style.width = "40%";
    a.fl.push({ textContent: "-60" });
    rec.hpSample(doc, mem, 33, out);
    rec.hpSample(doc, mem, 50, out); // the same number, still floating
    expect(out).toEqual([[0, "hp", "enemy-0", "100%"], [33, "hp", "enemy-0", "40%"], [33, "floater", "enemy-0", "-60"]]);
  });

  it("counts a bar change with no number on its unit, and checks the end against the server", () => {
    const rows: Row[] = [
      [0, "hp", "enemy-0", "100%"], [0, "hp", "ally-0", "100%"], // first draw: not a change
      [500, "hp", "enemy-0", "40%"],                              // the response landed - no number yet
      [1200, "floater", "enemy-0", "-60"],
      [2000, "hp", "ally-0", "55%"], [2016, "floater", "ally-0", "-45"],
    ];
    const s = rec.summariseHp(rows, [["enemy-0", 40, 100], ["ally-0", 55, 100]]);
    expect(s.changes).toBe(2);
    expect(s.withNumber).toBe(1);
    expect(s.withoutNumber).toEqual([[500, "hp", "enemy-0", "40%"]]);
    expect(s.endMatchesServer).toBe(true);
    expect(rec.summariseHp(rows, [["enemy-0", 30, 100], ["ally-0", 55, 100]]).endMatchesServer).toBe(false);
  });
});
