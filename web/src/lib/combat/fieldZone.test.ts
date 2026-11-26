/**
 * THE BATTLE FIELD IS A 1920x1080 LAYER FITTED INTO THE WINDOW (fieldZone.ts, 2026-10-13).
 * A smaller window used to crowd fixed-size figures, bars and HUD buttons into less room
 * (1536x730: a figure under a skill button); now the whole field is drawn smaller, and on a
 * bigger window bigger - and at 1920x1080 (the phone's landscape stage too) nothing changes.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FIELD_H, FIELD_W, fieldBoxToStage, fieldZone, hudFactorFor, stageFracToField } from "./fieldZone";

describe("fieldZone", () => {
  it("is the stage itself at 1920x1080 - nothing on the field moves there", () => {
    expect(fieldZone(1920, 1080)).toEqual({ left: 0, top: 0, scale: 1 });
  });

  it("fills a 16:9 window whole, at its scale", () => {
    expect(fieldZone(2560, 1440)).toEqual({ left: 0, top: 0, scale: 4 / 3 });
    const z = fieldZone(1280, 720);
    expect(z.scale).toBeCloseTo(2 / 3, 12);
    expect(z.left).toBeCloseTo(0, 9);
    expect(z.top).toBeCloseTo(0, 9);
  });

  it("is the largest 16:9 box, centred, in any other window", () => {
    for (const [w, h] of [[2268, 1080], [2560, 1080], [1920, 1200], [1366, 650], [1280, 600], [960, 1080]] as [number, number][]) {
      const z = fieldZone(w, h);
      const zw = FIELD_W * z.scale, zh = FIELD_H * z.scale;
      // fits, and touches two opposite sides
      expect(zw).toBeLessThanOrEqual(w + 1e-9);
      expect(zh).toBeLessThanOrEqual(h + 1e-9);
      expect(Math.abs(zw - w) < 1e-9 || Math.abs(zh - h) < 1e-9).toBe(true);
      // centred
      expect(z.left).toBeCloseTo((w - zw) / 2, 9);
      expect(z.top).toBeCloseTo((h - zh) / 2, 9);
    }
  });

  it("a stage not measured yet is drawn as it is", () => {
    expect(fieldZone(0, 0)).toEqual({ left: 0, top: 0, scale: 1 });
  });
});

describe("between the field and the stage", () => {
  const box = { leftPct: -0.72, topPct: 0, widthPct: 101.44, heightPct: 100 };

  it("changes nothing where the field is the stage", () => {
    const s = fieldBoxToStage(box, fieldZone(1920, 1080), 1920, 1080);
    for (const k of Object.keys(box) as (keyof typeof box)[]) expect(s[k]).toBeCloseTo(box[k], 9);
  });

  it("puts the field's box where the field is drawn: on 21:9 the map's box is the zone's, not the window's", () => {
    const [w, h] = [2560, 1080];
    const z = fieldZone(w, h);
    const s = fieldBoxToStage(box, z, w, h);
    expect((s.leftPct / 100) * w).toBeCloseTo(z.left + (box.leftPct / 100) * FIELD_W * z.scale, 6);
    expect((s.heightPct / 100) * h).toBeCloseTo(h, 6); // the map's height is the zone's, which is the window's here
  });

  it("stageFracToField is the way back", () => {
    for (const [w, h] of [[2560, 1080], [1366, 650], [1920, 1200]] as [number, number][]) {
      const z = fieldZone(w, h);
      const s = fieldBoxToStage(box, z, w, h);
      const back = stageFracToField({ left: s.leftPct / 100, top: s.topPct / 100, width: s.widthPct / 100, height: s.heightPct / 100 }, z, w, h);
      expect(back.left).toBeCloseTo(box.leftPct / 100, 9);
      expect(back.top).toBeCloseTo(box.topPct / 100, 9);
      expect(back.width).toBeCloseTo(box.widthPct / 100, 9);
      expect(back.height).toBeCloseTo(box.heightPct / 100, 9);
    }
  });
});

describe("the HUD's factor on a desktop", () => {
  it("is 1 at 1920x1080 and above - the desktop's HUD as it was", () => {
    expect(hudFactorFor(1920, 1080)).toBe(1);
    expect(hudFactorFor(2560, 1440)).toBe(1);
    expect(hudFactorFor(3440, 1440)).toBe(1);
  });

  it("is the field's below it, so the buttons shrink with the figures", () => {
    expect(hudFactorFor(1366, 650)).toBeCloseTo(650 / 1080, 12);
    expect(hudFactorFor(1280, 720)).toBeCloseTo(2 / 3, 12);
    expect(hudFactorFor(1366, 650)).toBe(fieldZone(1366, 650).scale);
  });
});

describe("the battle draws its figures on the field", () => {
  const battle = readFileSync("src/lib/Battle.svelte", "utf8");
  const sprites = readFileSync("src/lib/combat/BattleSpriteScene.svelte", "utf8");

  it("the figures' layer is inside the field, and the field is placed and scaled by the zone", () => {
    const field = battle.indexOf('class="field"');
    const fighters = battle.indexOf('<div class="fighters"');
    expect(field).toBeGreaterThan(0);
    expect(fighters).toBeGreaterThan(field);
    expect(battle).toMatch(/style="left:\{zone\.left\}px; top:\{zone\.top\}px; transform:scale\(\{zone\.scale\}\); --screen-px:\{1 \/ zone\.scale\}px;\{zone\.width \? ` width:\$\{zone\.width\}px;` : ''\}"/);
    expect(battle).toMatch(/\.field \{[^}]*width: 1920px; height: 1080px;[^}]*transform-origin: 0 0;/);
  });

  it("the map is projected for the field, and the picture placed on the stage from it", () => {
    expect(battle).toMatch(/const viewAspect = \$derived\(stageAspect > 0 \? FIELD_ASPECT : 0\);/);
    // the picture's own field: the figures' too, but for a published scene's in the box (battlePort.ts battleZones)
    expect(battle).toMatch(/scenePictureBox\(mapGeom, pictureZone, stageW, stageH, inPort\)/);
  });

  it("the walk-up measures the field, not the window", () => {
    expect(battle).toContain("createBattleFloor(() => fieldEl?.clientHeight ?? 0)");
    expect(battle).toContain("const w = fieldEl?.clientWidth ?? 1, h = fieldEl?.clientHeight ?? 1;");
  });

  it("the sprites' camera turns the drawn canvas back into the field's px", () => {
    expect(sprites).toMatch(/cam\.setOrigin\(0, 0\);\s*cam\.setZoom\(game\.scale\.width \/ layoutW\);/);
    expect(sprites).toContain('game.scale.on("resize", syncFieldZoom);');
  });
});
