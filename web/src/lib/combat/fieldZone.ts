/**
 * THE BATTLE FIELD IS A 1920x1080 LAYER, FITTED INTO THE WINDOW (2026-10-13).
 *
 * Everything that stands on the field - the figures (Phaser sprites, their
 * effects and numbers, the DOM figures with their bars and click targets) -
 * is laid out in a fixed 1920x1080 box, exactly as at 1920x1080 before, and
 * that box is drawn scaled into the largest 16:9 zone the stage holds,
 * centred. So the field is the composition Sprite Lab authors at 16:9 at every
 * window size: on 2560x1440 everything on it is 1.33x, on a 1366x650 laptop
 * 0.6x, and nothing on it moves against anything else.
 *
 * What is NOT on the field stays the stage's: the backdrop covers the whole
 * window (officialScene.ts coverMapBox), the HUD keeps to the window's edges.
 *
 * Why a layer and not the figures' own sizes: a figure's size was a fixed px
 * box times --sc while its place was a fraction of the window, so a smaller
 * window crowded fixed-size figures, bars and buttons into less room (1536x730
 * already put a figure under a skill button, 2026-10-13), and scaling the
 * figures alone would have left their spells, numbers and shadows at full
 * size. At 1920x1080 and on the phone's landscape stage (also 1920x1080) the
 * scale is 1 and the zone is the stage: nothing there changes.
 */
import type { MapBox } from "../officialScene";

export const FIELD_W = 1920;
export const FIELD_H = 1080;
export const FIELD_ASPECT = FIELD_W / FIELD_H;

/** Where the field is drawn on a stage `stageW` x `stageH` px: its corner and its scale; `width` its layout width where it is not FIELD_W. */
export type FieldZone = { left: number; top: number; scale: number; width?: number };

export function fieldZone(stageW: number, stageH: number): FieldZone {
  if (!(stageW > 0) || !(stageH > 0)) return { left: 0, top: 0, scale: 1 };
  const scale = Math.min(stageW / FIELD_W, stageH / FIELD_H);
  return { left: (stageW - FIELD_W * scale) / 2, top: (stageH - FIELD_H * scale) / 2, scale };
}

/**
 * THE FIGHT IN THE MAP'S RECTANGLE (combat/battlePort.ts; the developer, 2026-11-01): the field IS
 * the box, with nothing around it. It is 1080 tall as ever, so a figure's size follows the box's
 * height, and as wide as the box's shape makes that. A place on the field is a share of it, so x
 * follows the box's width and y its height, and every figure, bar and effect keeps its share.
 */
export function fillZone(stageW: number, stageH: number): FieldZone {
  if (!(stageW > 0) || !(stageH > 0)) return { left: 0, top: 0, scale: 1 };
  const scale = stageH / FIELD_H;
  return { left: 0, top: 0, scale, width: stageW / scale };
}

/**
 * A PUBLISHED SCENE IN THE MAP'S RECTANGLE (the developer, 2026-11-10: the Arena's maps, then the
 * dungeons' the same day): the whole screen's 1920x1080 field
 * scaled by the box's height and centred on it, its sides past the box's edges (the box clips them).
 * The picture keeps its own shape in the box, as tall as the box and about its middle
 * (battlePort.ts pictureBox), so on this field a figure stands on the same spot of the picture, at
 * the same size against it, as on the whole screen at 16:9. fillZone squeezes the field to the box's
 * shape instead, and that put a scene's outer figures 1.6 % (1920) to 2.2 % (1366) of the
 * picture's width nearer its middle than the whole screen had them.
 */
export function heightZone(stageW: number, stageH: number): FieldZone {
  if (!(stageW > 0) || !(stageH > 0)) return { left: 0, top: 0, scale: 1 };
  const scale = stageH / FIELD_H;
  return { left: (stageW - FIELD_W * scale) / 2, top: 0, scale };
}

/** A box in % of the FIELD (projectMap's, on the field's 16:9) as % of the STAGE. */
export function fieldBoxToStage(box: MapBox, zone: FieldZone, stageW: number, stageH: number): MapBox {
  const w = (zone.width ?? FIELD_W) * zone.scale, h = FIELD_H * zone.scale;
  return {
    leftPct: ((zone.left + (box.leftPct / 100) * w) / stageW) * 100,
    topPct: ((zone.top + (box.topPct / 100) * h) / stageH) * 100,
    widthPct: (((box.widthPct / 100) * w) / stageW) * 100,
    heightPct: (((box.heightPct / 100) * h) / stageH) * 100,
  };
}

type Frac = { left: number; top: number; width: number; height: number };

/** A box in fractions of the STAGE as fractions of the FIELD - where the backdrop lies on the figures' canvas. */
export function stageFracToField(box: Frac, zone: FieldZone, stageW: number, stageH: number): Frac {
  const w = (zone.width ?? FIELD_W) * zone.scale, h = FIELD_H * zone.scale;
  return {
    left: (box.left * stageW - zone.left) / w,
    top: (box.top * stageH - zone.top) / h,
    width: (box.width * stageW) / w,
    height: (box.height * stageH) / h,
  };
}

/**
 * The battle HUD's factor on a desktop window `w` x `h`: the field's, never above 1 - the HUD keeps
 * to the window's edges and shrinks with the field below 1920x1080, and is never drawn bigger than
 * the desktop's (CombatHudScene.svelte). The landscape stage has its own (HUD_SCALE_BATTLE).
 */
export function hudFactorFor(w: number, h: number): number {
  return Math.min(1, fieldZone(w, h).scale);
}
