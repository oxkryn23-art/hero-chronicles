/**
 * The PC battle HUD's data (pcBattle.ts), on a real battle from the engine
 * (resolveManual): the turn order the screen shows, the log cut at the turn
 * the screen has reached, and the server's estimate looked up.
 */
import { describe, it, expect } from "vitest";
import { resolveManual } from "../../../../src/engine/manual";
import { KNIGHT, CLERIC, ROGUE, ORC, OGRE } from "../../../../src/fixtures/heroes";
import type { Action } from "../../../../src/types/io";
import { timelineIds, logCut, logLines, estimateFor, hitsFor, hpGhost, averageLoss, TIMELINE_LENGTH, spreadPlates, placeSkills, placeCard, skillBoxes, plateFit, PLATE_H, PLATE_BOTTOM, type Box } from "./pcBattle";
import measured from "./pcSkillPlace.fixture.json";
import type { BattleEvent } from "../api";

const INPUT = { allies: [KNIGHT, CLERIC, ROGUE], enemies: [ORC, OGRE], seed: "pc-hud" };
function after(decisions: number) {
  let actions: Action[] = [];
  let out = resolveManual(INPUT, actions);
  for (let i = 0; i < decisions && out.status === "awaiting"; i++) {
    actions = [...actions, { skillId: out.availableSkills[0]!.id, targetId: out.enemies.find((u) => u.alive)!.id }];
    out = resolveManual(INPUT, actions);
  }
  if (out.status !== "awaiting") throw new Error("finished too early");
  return out;
}
const starts = (log: readonly BattleEvent[]) => log.filter((e) => e.type === "turn-start").map((e) => String(e.unitId));

describe("the turn order", () => {
  it("is the pending actor, then the server's projection, once the screen has caught up", () => {
    const s = after(2);
    const played = starts(s.log as unknown as BattleEvent[]);
    const ids = timelineIds(played, played.length, s.turnOrder);
    expect(ids[0]).toBe(s.actorId);
    expect(ids.slice(1)).toEqual(s.turnOrder.slice(0, TIMELINE_LENGTH - 1));
  });

  it("starts at the turn now playing while the screen is behind, the resolved turns first", () => {
    const s = after(2);
    const played = starts(s.log as unknown as BattleEvent[]);
    const cursor = played.length - 2;
    const ids = timelineIds(played, cursor, s.turnOrder);
    expect(ids.slice(0, 3)).toEqual(played.slice(cursor - 1));
    expect(ids[3]).toBe(s.turnOrder[0]);
  });
});

describe("the log", () => {
  it("tells nothing of a turn the screen has not started", () => {
    const s = after(3);
    const log = s.log as unknown as BattleEvent[];
    const cursor = 2;
    const cut = logCut(log, cursor);
    const shown = log.slice(0, cut);
    expect(starts(shown)).toHaveLength(cursor);
    // what is cut away begins with the next turn's start
    expect(log[cut]?.type).toBe("turn-start");
  });

  it("names who did what, the newest last", () => {
    const s = after(3);
    const units = new Map([...s.allies, ...s.enemies].map((u) => [u.id, { name: u.name, side: u.side as "ally" | "enemy" }]));
    const lines = logLines(s.log as unknown as BattleEvent[], units, new Map([[KNIGHT.skills[0]!.id, KNIGHT.skills[0]!.name]]));
    const text = lines.map((l) => l.parts.map((p) => p.t).join(""));
    const firstDamage = (s.log as unknown as BattleEvent[]).find((e) => e.type === "damage")!;
    expect(text.some((t) => t.includes(units.get(String(firstDamage.targetId))!.name) && t.includes(String(firstDamage.amount)))).toBe(true);
    expect(lines.length).toBeLessThanOrEqual(60);
  });
});

describe("the estimate", () => {
  it("is the server's own number for that cast and that unit", () => {
    const s = after(1);
    const [skillId, byAim] = Object.entries(s.damagePreview)[0]!;
    const [aimId, hits] = Object.entries(byAim)[0]!;
    expect(estimateFor(s.damagePreview, skillId, aimId, aimId)).toEqual(hits[aimId]);
    expect(estimateFor(s.damagePreview, "no-such-skill", aimId, aimId)).toBeNull();
    expect(estimateFor(undefined, skillId, aimId, aimId)).toBeNull();
  });
});

describe("the HP shadow", () => {
  it("is the average loss, the middle of the range, as one span in percent of the bar", () => {
    expect(averageLoss({ min: 38, max: 61 })).toBe(49.5);
    expect(hpGhost(90, 100, { min: 38, max: 61 })).toEqual({ left: 40.5, width: 49.5 });
    expect(hpGhost(80, 200, { min: 20, max: 30 })).toEqual({ left: 27.5, width: 12.5 });
    // a caster who cannot crit (or always does): one number, and that is the loss
    expect(hpGhost(80, 200, { min: 30, max: 30 })).toEqual({ left: 25, width: 15 });
  });

  it("never runs past an empty bar", () => {
    expect(hpGhost(10, 100, { min: 40, max: 70 })).toEqual({ left: 0, width: 10 });
  });
});

describe("the log, with the server's names", () => {
  it("names an enemy's cast by the name the server sends for the skills the log has used", () => {
    const s = after(4);
    const units = new Map([...s.allies, ...s.enemies].map((u) => [u.id, { name: u.name, side: u.side as "ally" | "enemy" }]));
    const lines = logLines(s.log as unknown as BattleEvent[], units, new Map(Object.entries(s.skillNames)));
    const enemyCast = (s.log as unknown as BattleEvent[]).find((e) => e.type === "skill-used" && String(e.sourceId).startsWith("enemy"));
    expect(enemyCast).toBeDefined();
    const text = lines.map((l) => l.parts.map((p) => p.t).join(""));
    expect(text).toContain(`${units.get(String(enemyCast!.sourceId))!.name} casts ${s.skillNames[String(enemyCast!.skillId)]}`);
    expect(text.some((t) => / acts$/.test(t))).toBe(false);
  });
});

describe("the shadow of the engine's own cast", () => {
  it("holds the bar the cast then leaves, on every unit it hits", () => {
    let checked = 0;
    let actions: Action[] = [];
    let out = resolveManual(INPUT, actions);
    for (let step = 0; step < 30 && out.status === "awaiting"; step++) {
      const now = out;
      const skill = now.availableSkills.find((sk) => now.damagePreview[sk.id]) ?? now.availableSkills[0]!;
      const aim = now.enemies.find((u) => u.alive)!;
      const hits = hitsFor(now.damagePreview, skill.id, aim.id);
      actions = [...actions, { skillId: skill.id, targetId: aim.id }];
      out = resolveManual(INPUT, actions);
      const log = (out.status === "awaiting" ? out.log : out.result.log) as unknown as BattleEvent[];
      const cast = log.slice(now.log.length);
      const used = cast.findIndex((e) => e.type === "skill-used" && e.sourceId === now.actorId);
      const end = cast.findIndex((e, i) => i > used && (e.type === "skill-used" || e.type === "turn-start"));
      for (const [id, est] of Object.entries(hits)) {
        const unit = now.enemies.find((u) => u.id === id)!;
        const last = cast.slice(used, end < 0 ? undefined : end).filter((e) => e.type === "damage" && e.targetId === id).pop()!;
        const g = hpGhost(unit.hp, unit.maxHp, est);
        const pct = (hp: number) => (100 * Math.max(0, hp)) / unit.maxHp;
        const rest = pct(Number(last.remainingHp));
        // the cast leaves the bar at one end of the range: the plain hit's or the crit's
        expect([pct(unit.hp - est.min), pct(unit.hp - est.max)].some((v) => Math.abs(v - rest) < 1e-9)).toBe(true);
        // and the shadow's edge stands halfway between the two, from the HP now
        const mid = pct(unit.hp - (est.min + est.max) / 2);
        expect(g.left).toBeCloseTo(mid, 9);
        expect(g.width).toBeCloseTo(pct(unit.hp) - mid, 9);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(10);
    expect(hitsFor(undefined, "x", "enemy-0")).toEqual({});
  });
});

describe("spreadPlates - the allies' plates side by side", () => {
  it("keeps plates where they stand when they have room", () => {
    expect(spreadPlates([330, 755, 1175, 1600], 300, 8, 1920)).toEqual([330, 755, 1175, 1600]);
  });
  it("pushes apart two allies standing close (an arena scene), in x order, whatever the unit order", () => {
    // the 2nd unit stands left of the 1st, 70 px apart: they end 308 px apart, the left one stays
    expect(spreadPlates([400, 330, 755, 1600], 300, 8, 1920)).toEqual([638, 330, 946, 1600]);
  });
  it("moves the row left when it would run off the right edge, never past the left one", () => {
    expect(spreadPlates([1700, 1750], 300, 8, 1920)).toEqual([1454, 1762]);
    expect(spreadPlates([10, 20], 300, 8, 400)).toEqual([158, 466]);
  });
  it("leaves an unmeasured ally out", () => {
    expect(spreadPlates([null, 500], 300, 8, 1920)).toEqual([null, 500]);
  });
});

/**
 * The skills' place, on figures and HUD measured in the real battle (2026-10-18,
 * main 4295ce78, every Nelychbo scene at 1920x1080 and 1366x768 in headless
 * Chrome): the 1-1, 1-7, 1-8 waves 2 and 3 there - the scenes where the old
 * arc covered an enemy, left the window, or met the log tab and the keys.
 */
type Measured = { view: { w: number; h: number }; k: number; figures: Array<{ id: string; side: string; boxes: Box[] }>; hud: Array<Box & { id: string }> };
const scenes = measured as Record<string, Measured>;
const overlaps = (a: Box, b: Box) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const union = (bs: Box[]): Box => ({ l: Math.min(...bs.map((b) => b.l)), t: Math.min(...bs.map((b) => b.t)), r: Math.max(...bs.map((b) => b.r)), b: Math.max(...bs.map((b) => b.b)) });
/** The arc as it stood until 2026-10-18: over the bars, offsets at k = 1. */
const OLD_ARC = [{ dx: -150, dy: -136 }, { dx: 0, dy: -196 }, { dx: 150, dy: -136 }];

describe("placeSkills - the acting hero's skills cover nothing and stay in the window", () => {
  for (const [name, m] of Object.entries(scenes)) {
    for (const actor of m.figures.filter((f) => f.side === "ally")) {
      it(`${name}, ${actor.id} acting`, () => {
        const obstacles = [...m.figures.flatMap((f) => f.boxes), ...m.hud];
        const place = placeSkills({ n: 3, actor: union(actor.boxes), obstacles, view: m.view, k: m.k });
        const boxes = skillBoxes(place, m.k);
        expect(place.clear).toBe(true);
        for (const b of boxes) {
          expect(b.l).toBeGreaterThanOrEqual(0); expect(b.t).toBeGreaterThanOrEqual(0);
          expect(b.r).toBeLessThanOrEqual(m.view.w); expect(b.b).toBeLessThanOrEqual(m.view.h);
          for (const f of m.figures) for (const fb of f.boxes) expect(overlaps(b, fb), `${f.id} under a skill`).toBe(false);
          for (const h of m.hud) expect(overlaps(b, h), `${h.id} under a skill`).toBe(false);
        }
        // full size wherever it fits: these scenes all leave room for it
        expect(place.scale).toBe(1);
      });
    }
  }
  it("the old arc over the bars covered an enemy in these same scenes (what the test would catch)", () => {
    let covered = 0;
    for (const m of Object.values(scenes)) for (const actor of m.figures.filter((f) => f.side === "ally")) {
      const bars = actor.boxes[1]!; // body, bars, click area: the probe's order
      const cx = (bars.l + bars.r) / 2;
      const old = skillBoxes({ centres: OLD_ARC.map((a) => ({ x: cx + a.dx * m.k, y: bars.t + a.dy * m.k })), scale: 1 }, m.k);
      if (old.some((b) => m.figures.some((f) => f.side === "enemy" && f.boxes.some((fb) => overlaps(b, fb))))) covered++;
    }
    expect(covered).toBeGreaterThan(10);
  });
  it("goes beside the hero, then smaller, when there is no room under it - and never leaves the window", () => {
    const view = { w: 1000, h: 600 };
    const actor = { l: 450, t: 300, r: 550, b: 590 };
    // the floor under the hero is taken: the nearest clear place is beside it, at full size
    const beside = placeSkills({ n: 3, actor, obstacles: [], view, k: 1 });
    expect(beside.clear).toBe(true);
    expect(beside.scale).toBe(1);
    for (const b of skillBoxes(beside, 1)) expect(overlaps(b, actor)).toBe(false);
    // the whole window but a narrow strip is taken: the arc shrinks to fit the strip
    const strip = placeSkills({ n: 3, actor, obstacles: [{ l: 0, t: 0, r: 1000, b: 440 }, { l: 0, t: 440, r: 440, b: 600 }], view, k: 1 });
    expect(strip.clear).toBe(true);
    expect(strip.scale).toBeLessThan(1);
    // nowhere at all: the smallest arc, inside the window, marked not clear
    const packed = placeSkills({ n: 3, actor, obstacles: [{ l: 0, t: 0, r: 1000, b: 600 }], view, k: 1 });
    expect(packed.clear).toBe(false);
    for (const b of skillBoxes(packed, 1)) { expect(b.l).toBeGreaterThanOrEqual(0); expect(b.r).toBeLessThanOrEqual(1000); expect(b.b).toBeLessThanOrEqual(600); }
  });
});

describe("placeCard - the picked skill's card hides no figure", () => {
  for (const [name, m] of Object.entries(scenes)) {
    it(name, () => {
      const obstacles = [...m.figures.flatMap((f) => f.boxes), ...m.hud];
      for (const actor of m.figures.filter((f) => f.side === "ally")) {
        const skills = skillBoxes(placeSkills({ n: 3, actor: union(actor.boxes), obstacles, view: m.view, k: m.k }), m.k);
        const size = { w: 320 * m.k, h: 150 * m.k };
        const at = placeCard({ skills, size, obstacles, view: m.view, gap: 12 * m.k });
        const card = { l: at.left, t: at.top, r: at.left + size.w, b: at.top + size.h };
        expect(at.clear).toBe(true);
        expect(card.l >= 0 && card.t >= 0 && card.r <= m.view.w && card.b <= m.view.h).toBe(true);
        for (const ob of [...obstacles, ...skills]) expect(overlaps(card, ob)).toBe(false);
      }
    });
  }
});

describe("placeCard - skills in a corner: the card is whole in the field, on the side there is room", () => {
  const view = { w: 1280, h: 680 };
  const size = { w: 320, h: 150 };
  const corners: Record<string, Box[]> = {
    "top-left": [{ l: 4, t: 4, r: 70, b: 70 }],
    "top-right": [{ l: 1210, t: 4, r: 1276, b: 70 }],
    "bottom-left": [{ l: 4, t: 610, r: 70, b: 676 }],
    "bottom-right": [{ l: 1210, t: 610, r: 1276, b: 676 }],
  };
  for (const [name, skills] of Object.entries(corners)) {
    it(name, () => {
      for (const obstacles of [[], [{ l: 300, t: 200, r: 980, b: 480 }]]) {
        const at = placeCard({ skills, size, obstacles, view, gap: 12 });
        const card = { l: at.left, t: at.top, r: at.left + size.w, b: at.top + size.h };
        expect(card.l).toBeGreaterThanOrEqual(12);
        expect(card.t).toBeGreaterThanOrEqual(12);
        expect(card.r).toBeLessThanOrEqual(view.w - 12);
        expect(card.b).toBeLessThanOrEqual(view.h - 12);
        for (const s of skills) expect(overlaps(card, s)).toBe(false);
      }
    });
  }
  it("nowhere clear: right of the skills when that fits, else left of them - still whole", () => {
    const wall = [{ l: 0, t: 0, r: 1280, b: 680 }];
    const left = placeCard({ skills: [{ l: 1100, t: 300, r: 1160, b: 360 }], size, obstacles: wall, view, gap: 12 });
    expect(left.left + size.w).toBeLessThanOrEqual(1100 - 12);
    const right = placeCard({ skills: [{ l: 40, t: 300, r: 100, b: 360 }], size, obstacles: wall, view, gap: 12 });
    expect(right.left).toBe(112);
  });
});

describe("plateFit - the allies' plates never stand over an ally's feet", () => {
  for (const [name, m] of Object.entries(scenes)) {
    it(name, () => {
      const lowest = Math.max(...m.figures.filter((f) => f.side === "ally").flatMap((f) => f.boxes.map((b) => b.b)));
      const fit = plateFit(lowest, m.view.h, m.k);
      const top = m.view.h - PLATE_BOTTOM - (fit.slim ? 40 : PLATE_H) * fit.scale;
      expect(top).toBeGreaterThanOrEqual(lowest);
    });
  }
  it("is the full plate where it fits, and slim only in 1-7, where the heroes stand lowest", () => {
    const slim = Object.entries(scenes).filter(([, m]) => plateFit(Math.max(...m.figures.filter((f) => f.side === "ally").flatMap((f) => f.boxes.map((b) => b.b))), m.view.h, m.k).slim).map(([n]) => n);
    expect(slim.sort()).toEqual(["pc1366:nelychbo-7-1", "pc1920:nelychbo-7-1"]);
    expect(plateFit(null, 1080, 1)).toEqual({ slim: false, scale: 1 });
  });
});
