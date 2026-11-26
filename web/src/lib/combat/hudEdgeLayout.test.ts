/**
 * The battle HUD's edge layout - the landscape stage's (landscapeStage.ts):
 * on a phone the HUD is drawn 1.6x (HUD_SCALE_BATTLE), and its bottom-corner
 * rows lay across the ally figures. hudLayout(w, h, true) moves the buttons
 * round the field's edges; the figures do not move. The desktop layout is
 * CombatHudScene.test.ts's - untouched, and checked here only to be the old one.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HUD_SCALE_BATTLE, STAGE_W, STAGE_H } from "../landscapeStage";
import { slotGeom } from "../battleFloor";
import { rowTipAnchor } from "./hudLayers";

type Rect = { x: number; y: number; w: number; h: number };
type Zone = Rect & { id: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mod: any;

beforeAll(async () => {
  // CombatHudScene.js extends the GLOBAL Phaser.Scene; these tests only call its
  // pure layout functions, so a bare stand-in is enough (no canvas, no Phaser import).
  (globalThis as unknown as { Phaser: unknown }).Phaser ??= { Scene: class {} };
  mod = await import("./CombatHudScene.js");
});

// The HUD layer on the stage is laid out 1/factor of the 1920x1080 stage (landscapeStage.css).
const W = STAGE_W / HUD_SCALE_BATTLE, H = STAGE_H / HUD_SCALE_BATTLE;
const zones = (edge: boolean): Zone[] => mod.hudHotzones(W, H, true, true, true, edge);
const overlap = (a: Rect, b: Rect) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;

describe("the battle HUD's edge layout (the landscape stage)", () => {
  it("off the stage the layout is the bottom-corner one it always was", () => {
    const L = mod.hudLayout(W, H, false);
    const row = mod.skillRow(W, H);
    expect(L.skills.map((r: Rect) => r.x)).toEqual(row.xs);
    expect(L.skills.every((r: Rect) => r.y === row.y)).toBe(true);
    expect(L.speed[0]).toEqual({ x: mod.SPEED.x, y: H - mod.SPEED.marginBottom - mod.SPEED.h, w: mod.SPEED.w, h: mod.SPEED.h });
    expect(mod.hudHotzones(W, H, true, true, true)).toEqual(zones(false));
  });

  it("every button is inside the canvas and no two overlap", () => {
    const z = zones(true);
    expect(z.map((r) => r.id).sort()).toEqual(["auto", "forcecrit", "gear", "instakill", "sethp1", "skill0", "skill1", "skill2", "speed1", "speed2", "speed3"]);
    for (const r of z) {
      expect(r.x, r.id).toBeGreaterThanOrEqual(0);
      expect(r.y, r.id).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w, r.id).toBeLessThanOrEqual(W);
      expect(r.y + r.h, r.id).toBeLessThanOrEqual(H);
    }
    for (let i = 0; i < z.length; i++) for (let j = i + 1; j < z.length; j++) expect(overlap(z[i]!, z[j]!), `${z[i]!.id} x ${z[j]!.id}`).toBe(false);
  });

  it("the skill column stays under the top-right plates and keeps the full slot size on a phone", () => {
    const sk = zones(true).filter((r) => r.id.startsWith("skill"));
    expect(sk.map((r) => r.w)).toEqual([mod.SKILLS.size, mod.SKILLS.size, mod.SKILLS.size]);
    expect(sk[0]!.y).toBeGreaterThanOrEqual(mod.TIME_BTN.y + mod.TIME_BTN.h);
    // data order reads top to bottom
    expect(sk[0]!.y).toBeLessThan(sk[1]!.y);
    expect(sk[1]!.y).toBeLessThan(sk[2]!.y);
  });

  it("no button below the top band stands over an ally slot of the default formation (battleFloor.slotGeom)", () => {
    // An ally is drawn round its slot's x; its HP bar is the widest part, 122px
    // (Battle.svelte .barshape). Checked on the stage, in stage px.
    const bar = Number(/\.barshape\s*\{[^}]*?width:\s*(\d+)px/.exec(readFileSync(resolve(process.cwd(), "src/lib/Battle.svelte"), "utf8"))![1]);
    expect(bar).toBeGreaterThan(0);
    for (const count of [1, 2, 3, 4]) {
      const spans = Array.from({ length: count }, (_, i) => {
        const cx = (slotGeom(i, count, false, false).left / 100) * STAGE_W;
        return [cx - bar / 2, cx + bar / 2] as const;
      });
      for (const z of zones(true)) {
        if (z.id === "gear" || z.id.startsWith("speed")) continue; // the top band, over the sky
        const l = z.x * HUD_SCALE_BATTLE, r = (z.x + z.w) * HUD_SCALE_BATTLE;
        for (const [a, b] of spans) expect(r <= a || l >= b, `${z.id} over an ally of ${count} (${Math.round(a)}..${Math.round(b)})`).toBe(true);
      }
    }
  });

  it("the speed row stays in the top band, beside the cog", () => {
    const z = zones(true);
    const gear = z.find((r) => r.id === "gear")!;
    for (const s of z.filter((r) => r.id.startsWith("speed"))) {
      expect(s.x).toBeGreaterThan(gear.x + gear.w);
      expect(s.y + s.h).toBeLessThanOrEqual(gear.y + gear.h + 4);
    }
  });

  it("the autoplay tip goes over AUTO, not over the whole speed-and-AUTO row (CombatHudScene.svelte)", () => {
    const boxes = zones(true).map((z) => ({ id: z.id, left: z.x, top: z.y }));
    const auto = boxes.find((b) => b.id === "auto")!;
    // the wrapper's own choice on the stage: AUTO alone
    const src = readFileSync(resolve(process.cwd(), "src/lib/combat/CombatHudScene.svelte"), "utf8");
    expect(src).toContain('rowTipAnchor(edgeLayout ? boxes.filter((b) => b.id === "auto") : boxes)');
    const at = rowTipAnchor(boxes.filter((b) => b.id === "auto"))!;
    expect(at.left).toBe(auto.left);
    expect(at.bottom).toBeLessThan(auto.top);
    expect(at.bottom).toBeGreaterThan(H / 2); // down by AUTO, in the bottom-left corner
    // the whole row would hang it from the speed row at the TOP edge - off the screen, the tip hangs upwards
    expect(rowTipAnchor(boxes)!.bottom).toBeLessThan(mod.GEAR.y + mod.GEAR.size);
  });
});
