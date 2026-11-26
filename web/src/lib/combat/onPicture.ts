/**
 * WHERE A SCENE'S FIGURE STANDS ON ITS PICTURE, from the very functions the battle lays it out with
 * (Battle.svelte: battleZones, projectMap, projectFigureFeet, fieldBoxToStage, pictureBox): its feet
 * as shares of the drawn picture's width and height, and its standing body as a share of the
 * picture's height (a character's own frame cancels out of every comparison, so it is left out).
 * For the tests that hold every scene's figures to the whole screen's places (arenaPlacement.test.ts)
 * and the tool that turns a live measurement into their fixture (tools/battle_viewport/arena_fixture.ts).
 */
import { projectFigureFeet, projectMap, FIG_WORLD_H, type FigureKind, type OfficialFigure, type OfficialScene } from "../officialScene";
import { FIELD_ASPECT, FIELD_H, FIELD_W, fieldBoxToStage } from "./fieldZone";
import { battleZones, keepInsideBox, pictureBox, BAR_HALF_PX } from "./battlePort";

/** `moved`: keepInsideBox moved it in; `bar`: its HP bar's sides on the stage, px. */
export type OnPicture = { x: number; y: number; h: number; inBox: { x: number; y: number }; moved: boolean; bar: { l: number; r: number } };

export function figureOnPicture(
  scene: OfficialScene, fig: OfficialFigure, kind: FigureKind, mapAspect: number,
  stage: { w: number; h: number; port: boolean },
): OnPicture {
  const { figures, picture } = battleZones(stage.w, stage.h, stage.port, true);
  const map = projectMap(scene.cam, FIELD_ASPECT, mapAspect);
  const p = projectFigureFeet(scene, fig, mapAspect, map, kind);
  const fw = (figures.width ?? FIELD_W) * figures.scale, fh = FIELD_H * figures.scale;
  const leftPct = stage.port ? keepInsideBox(p.leftPct, figures, stage.w) : p.leftPct;
  const fx = figures.left + (leftPct / 100) * fw, fy = figures.top + (p.topPct / 100) * fh;
  const pic = pictureBox(fieldBoxToStage(map, picture, stage.w, stage.h), stage.port ? stage.w / stage.h : 0);
  const pl = (pic.leftPct / 100) * stage.w, pt = (pic.topPct / 100) * stage.h;
  const pw = (pic.widthPct / 100) * stage.w, ph = (pic.heightPct / 100) * stage.h;
  const body = (FIG_WORLD_H / 10) * (map.heightPct / 100) * FIELD_H * p.scale * figures.scale;
  return { x: (fx - pl) / pw, y: (fy - pt) / ph, h: body / ph, inBox: { x: fx / stage.w, y: fy / stage.h }, moved: leftPct !== p.leftPct,
    bar: { l: fx - BAR_HALF_PX * figures.scale, r: fx + BAR_HALF_PX * figures.scale } };
}
