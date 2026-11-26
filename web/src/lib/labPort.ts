/**
 * SPRITE LAB DRAWS A SCENE AS THE PLAYER SEES IT (the developer, 2026-11-11: "what I see in the lab
 * = what the player sees").
 *
 * The fight on the PC stands in the world map's rectangle (pcLayout.ts pcMapRect, 1700x1004 in a
 * 1920x1080 window; combat/battlePort.ts): a published scene's figures on heightZone - the whole
 * screen's 1920x1080 field scaled by the box's height and centred, its sides past the box - and its
 * picture placed by scenePictureBox. The phone has no box: its landscape stage is the whole 16:9
 * field (fieldZone, scale 1).
 *
 * The lab's Three.js views are a flat orthographic camera 10 world units tall (officialScene.ts),
 * and a figure's x/y ARE world units, so they never depend on the view. What the view decides is
 * the crop and the picture. So the lab's stage is drawn with the box's own shape (`labFrame`), its
 * camera keeps the scene's camera (`halfH = 5 / zoom`, the width the box's shape gives), and the
 * map's plane is placed from the fight's own calls (`labMapPlane`): battleZones, projectMap and
 * scenePictureBox - the functions Battle.svelte runs, never a copy of them. On that stage a figure
 * at world x, y stands where the fight draws it, at the same height against the picture.
 *
 * keepInsideBox (battlePort.ts) moves a figure whose HP bar would cross the box's side in by just
 * enough; the lab NEVER moves anything - it shows the band where that happens (`safeBand`) and
 * names each figure the fight would move, and by how much (`barWarnings`). Positions and sizes are
 * the developer's, by hand.
 *
 * Pure: no DOM, no Three.js - the lab applies the numbers.
 */
import { pcMapRect } from "./pcLayout";
import { battleZones, keepInsideBox, scenePictureBox } from "./combat/battlePort";
import { FIELD_ASPECT, FIELD_H, FIELD_W } from "./combat/fieldZone";
import { projectFigureFeet, projectMap, type OfficialCam, type OfficialScene } from "./officialScene";

export type LabPreviewId = "1920x1080" | "1366x768" | "1280x680" | "phone";
export type LabPreview = { id: LabPreviewId; label: string; w: number; h: number; port: boolean };

/** The window sizes the lab previews: three PC windows (the fight in the box) and the phone (its landscape stage). */
export const LAB_PREVIEWS: readonly LabPreview[] = [
  { id: "1920x1080", label: "PC 1920x1080", w: 1920, h: 1080, port: true },
  { id: "1366x768", label: "PC 1366x768", w: 1366, h: 768, port: true },
  { id: "1280x680", label: "PC 1280x680", w: 1280, h: 680, port: true },
  { id: "phone", label: "Phone (landscape stage)", w: FIELD_W, h: FIELD_H, port: false },
];
export const DEFAULT_LAB_PREVIEW: LabPreviewId = "1920x1080";
export const LAB_PREVIEW_KEY = "hc_spritelab_preview_v1";

export const labPreview = (id: string | null | undefined): LabPreview =>
  LAB_PREVIEWS.find((p) => p.id === id) ?? LAB_PREVIEWS.find((p) => p.id === DEFAULT_LAB_PREVIEW)!;

/** The stage the fight is drawn on in that window: the box on the PC, the 1920x1080 landscape stage on the phone. */
export type PreviewStage = { w: number; h: number; port: boolean };
export function previewStage(p: LabPreview): PreviewStage {
  if (!p.port) return { w: FIELD_W, h: FIELD_H, port: false };
  const r = pcMapRect(p.w, p.h);
  return { w: r.width, h: r.height, port: true };
}

export type Rect = { left: number; top: number; width: number; height: number };

/**
 * Where the lab draws that stage in its own window `winW` x `winH`: the previewed window scaled to
 * fit the lab's and centred, and the box where that window has it. When the lab's window IS the
 * previewed size, the frame is the game's box to the pixel. The phone's stage is fitted whole.
 */
export function labFrame(p: LabPreview, winW: number, winH: number): Rect {
  if (!(winW > 0) || !(winH > 0)) return { left: 0, top: 0, width: Math.max(1, winW), height: Math.max(1, winH) };
  const s = Math.min(winW / p.w, winH / p.h);
  const ox = (winW - p.w * s) / 2, oy = (winH - p.h * s) / 2;
  if (!p.port) return { left: ox, top: oy, width: p.w * s, height: p.h * s };
  const r = pcMapRect(p.w, p.h);
  return { left: ox + r.left * s, top: oy + r.top * s, width: r.width * s, height: r.height * s };
}

/**
 * Where the lab draws that stage in the room its panels leave (`area`, px of the lab's window):
 * the stage's own shape, as large as fits, centred. Only the scale changes - a figure's x/y are
 * world units of a camera whose height is the stage's, and a drag reads the canvas's own rect - so
 * what is placed here stands where the fight draws it, at any size of the lab's window.
 */
export function labFit(p: LabPreview, area: Rect): Rect {
  const st = previewStage(p);
  if (!(area.width > 0) || !(area.height > 0)) return { left: area.left, top: area.top, width: 1, height: 1 };
  const s = Math.min(area.width / st.w, area.height / st.h);
  const width = st.w * s, height = st.h * s;
  return { left: area.left + (area.width - width) / 2, top: area.top + (area.height - height) / 2, width, height };
}

/**
 * The map's plane in the lab's world (a plane 10 x mapAspect wide and 10 tall at scale 1, as the lab
 * builds it): its centre and its scale on each axis, for the scene's camera on `stage`. The picture
 * the fight draws (Battle.svelte bgGeom), turned from % of the stage into the lab camera's world.
 */
export function labMapPlane(cam: OfficialCam, mapAspect: number, stage: PreviewStage): { x: number; y: number; sx: number; sy: number } {
  if (!(mapAspect > 0) || !(stage.w > 0) || !(stage.h > 0)) return { x: 0, y: 0, sx: 1, sy: 1 };
  const mapGeom = projectMap(cam, FIELD_ASPECT, mapAspect);
  const { picture } = battleZones(stage.w, stage.h, stage.port, true);
  const bg = scenePictureBox(mapGeom, picture, stage.w, stage.h, stage.port);
  const viewW = (10 * (stage.w / stage.h)) / cam.zoom, viewH = 10 / cam.zoom;
  const left = cam.panX - viewW / 2, top = cam.panY + viewH / 2;
  return {
    x: left + ((bg.leftPct + bg.widthPct / 2) / 100) * viewW,
    y: top - ((bg.topPct + bg.heightPct / 2) / 100) * viewH,
    sx: ((bg.widthPct / 100) * viewW) / (10 * mapAspect),
    sy: ((bg.heightPct / 100) * viewH) / 10,
  };
}

/**
 * The band at each side of the box where a figure's feet put its HP bar over the box's edge, in %
 * of the stage's width: feet left of `lo` or right of `hi` are moved in by the fight. Read off
 * keepInsideBox itself (where it sends the field's two edges). Null where nothing is moved (the phone).
 */
export function safeBand(stage: PreviewStage): { lo: number; hi: number } | null {
  if (!stage.port) return null;
  const zone = battleZones(stage.w, stage.h, true, true).figures;
  const w = zone.width ?? FIELD_W;
  const toStage = (leftPct: number) => ((zone.left + (leftPct / 100) * w * zone.scale) / stage.w) * 100;
  return { lo: toStage(keepInsideBox(-1000, zone, stage.w)), hi: toStage(keepInsideBox(1000, zone, stage.w)) };
}

export type BarWarning = { side: "hero" | "enemy"; slot: number; id: string; movedPx: number };

/**
 * Every figure of `scene` the fight moves in so that its HP bar stays inside the box
 * (keepInsideBox), with how far, in px of the previewed window (+ to the right). The scene is
 * only read. [] on the phone.
 */
export function barWarnings(
  scene: Pick<OfficialScene, "cam" | "ground" | "heroes" | "enemies">,
  mapAspect: number,
  stage: PreviewStage,
): BarWarning[] {
  if (!stage.port || !(mapAspect > 0)) return [];
  const zone = battleZones(stage.w, stage.h, true, true).figures;
  const w = zone.width ?? FIELD_W;
  const mapGeom = projectMap(scene.cam, FIELD_ASPECT, mapAspect);
  const out: BarWarning[] = [];
  for (const [side, list] of [["hero", scene.heroes ?? []], ["enemy", scene.enemies ?? []]] as const) {
    for (const fig of list) {
      const p = projectFigureFeet(scene as OfficialScene, fig, mapAspect, mapGeom);
      const moved = keepInsideBox(p.leftPct, zone, stage.w) - p.leftPct;
      if (moved !== 0) out.push({ side, slot: fig.slot, id: fig.id, movedPx: (moved / 100) * w * zone.scale });
    }
  }
  return out;
}
