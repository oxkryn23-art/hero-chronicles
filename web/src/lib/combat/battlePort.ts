/**
 * THE PC FIGHT STANDS WHERE THE MAP STANDS (the developer, 2026-11-01; featureFlags
 * BATTLE_IN_VIEWPORT). The top bar and the side menu stay where the village has them, and the
 * fight - backdrop, figures, bars, HUD, its loading screen, its result - fills the very
 * rectangle the world map fills (pcLayout.ts pcMapRect), to the pixel, with no frame and no
 * bands. It is laid out as on the whole screen, with the box for the screen: the field fills the
 * rectangle (fieldZone.ts fillZone), the picture covers it, a place is a share of its width and
 * of its height, a figure's size follows its height, nothing closed up or moved for anything
 * around it. The chat folds to its button for the fight (`fightChat`), and the picture goes on
 * blurred under the bar and the menu alone (World.svelte `.underhud`).
 *
 * App draws `.battleport` at this box; `contain: layout paint` makes it the containing block
 * of every `position: fixed` layer of the fight, as #app is on the phone's stage
 * (landscapeStage.ts). What reads the window instead asks `battleView()` / `battleStage()`
 * here; a rule sized in vw/vh gets its copy in battlePort.css.
 */
import { writable } from "svelte/store";
import { BATTLE_IN_VIEWPORT } from "../featureFlags";
import { pcMapRect } from "../pcLayout";
import { stageBox } from "../landscapeStage";
import { coverMapBox, type MapBox } from "../officialScene";
import { FIELD_W, fieldBoxToStage, fieldZone, fillZone, heightZone, type FieldZone } from "./fieldZone";

/**
 * The fight's two layers on a stage `stageW` x `stageH`: the field the figures stand on and the
 * field the picture is placed from (pictureBox). Off the box both are the whole screen's fieldZone.
 * In the box the picture is always placed from fillZone. Figures on a published scene - an Arena
 * map (2026-11-10) or a dungeon's wave (2026-11-10, the same day) - stand on heightZone, which keeps
 * every figure where the whole screen has it on the picture (the developer: "as before the fight
 * moved into the box"); a fight with no scene, laid out on the field alone, stays on fillZone.
 * `onScene`: the figures stand on a published scene (Battle.svelte officialActive).
 */
export function battleZones(stageW: number, stageH: number, port: boolean, onScene: boolean): { figures: FieldZone; picture: FieldZone } {
  if (!port) { const z = fieldZone(stageW, stageH); return { figures: z, picture: z }; }
  const picture = fillZone(stageW, stageH);
  return { figures: onScene ? heightZone(stageW, stageH) : picture, picture };
}

/**
 * How far a figure's feet must stay from the box's side, in field px: half its HP bar (Battle.svelte
 * `.barstack`, 144 field px wide, centred on the feet; the click target is narrower) and a margin.
 */
export const BAR_HALF_PX = 72;
export const FIGURE_CLEAR_PX = BAR_HALF_PX + 12;

/**
 * A figure's place across the field (`leftPct`, % of the zone's width) moved in just far enough that
 * its bar stays inside a stage `stageW` px wide: heightZone's field runs past a box narrower than
 * 16:9, and the whole screen's exact spot would put an outer figure's bar over the box's edge
 * (nelychbo-8-2's far-left hero at 1366x768, by 0.6 px). Every other place is returned as it is.
 */
export function keepInsideBox(leftPct: number, zone: FieldZone, stageW: number, clearPx = FIGURE_CLEAR_PX): number {
  const w = zone.width ?? FIELD_W;
  if (!(stageW > 0) || !(zone.scale > 0) || !(w > 0)) return leftPct;
  const lo = -zone.left / zone.scale + clearPx, hi = (stageW - zone.left) / zone.scale - clearPx;
  if (!(hi > lo)) return leftPct;
  const x = (leftPct / 100) * w;
  return x < lo ? (lo / w) * 100 : x > hi ? (hi / w) * 100 : leftPct;
}

export type PortBox = { left: number; top: number; width: number; height: number };

/** The box in a window `w` x `h`: the world map's rectangle, not a sum of this file's own. */
export const battlePortBox = (w: number, h: number): PortBox => pcMapRect(w, h);

/**
 * The box the map's picture is drawn in, from the field's map box on the stage. It grows to cover
 * the view (coverMapBox). In the fight's box (`portAspect`, its width over its height; 0 off it) that
 * is the whole screen's cover with the height kept and the width what the picture's own shape then
 * takes about its middle, so a figure stands against the picture's height as on the whole screen,
 * and the picture still reaches every edge. It is never drawn out of shape.
 */
export function pictureBox(onStage: MapBox, portAspect: number): MapBox {
  const whole = coverMapBox(onStage);
  if (!(portAspect > 0)) return whole;
  const widthPct = whole.widthPct * ((16 / 9) / portAspect);
  return coverMapBox({ ...whole, widthPct, leftPct: whole.leftPct + whole.widthPct / 2 - widthPct / 2 }, 0);
}

/**
 * Where a published scene's PICTURE is drawn on a stage `stageW` x `stageH`, in % of the stage
 * (Battle.svelte bgGeom): `mapGeom`, the map projected on the 16:9 field, placed by the picture's
 * zone and grown to cover (pictureBox). Sprite Lab draws its map plane from this same call
 * (labPort.ts), so the lab's picture is the fight's.
 */
export function scenePictureBox(mapGeom: MapBox, pictureZone: FieldZone, stageW: number, stageH: number, port: boolean): MapBox {
  return pictureBox(fieldBoxToStage(mapGeom, pictureZone, stageW, stageH), port && stageH > 0 ? stageW / stageH : 0);
}

/** The chat's folded button, off the box's left edge: what stands short of this is clear of it. */
export const PORT_CHAT_BUTTON_R = 150;

/**
 * The chat across a fight: folded as the player's own press folds it when the fight begins,
 * theirs to open during it, and when the fight is over as it was before. `fight` is called
 * with each new value; a repeat changes nothing, so a press during the fight stands.
 */
export function fightChat(chat: { open: () => boolean; fold: () => void; unfold: () => void }): (fight: boolean) => void {
  let before: boolean | null = null;
  return (fight) => {
    if (fight && before === null) {
      before = chat.open();
      if (before) chat.fold();
    } else if (!fight && before !== null) {
      const was = before;
      before = null;
      if (was !== chat.open()) { if (was) chat.unfold(); else chat.fold(); }
    }
  };
}

/** The fight's picture, for its blurred continuation under the bar and the menu (World.svelte). */
export const portBackdrop = writable<string | null>(null);

/** Does this fight stand in the box? Only on the PC layout (the phone never has it), only with the flag. */
export const battleInViewport = (pc: boolean, flag: boolean = BATTLE_IN_VIEWPORT): boolean => flag && pc;

/** The box's element while a fight stands in it. */
const portEl = (): HTMLElement | null => (typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".battleport"));

/** The size the fight is laid out in: the box, else the window as it has always been. */
export function battleView(): { w: number; h: number; port: boolean } {
  const el = portEl();
  if (el && el.clientWidth > 0) return { w: el.clientWidth, h: el.clientHeight, port: true };
  return { w: window.innerWidth, h: window.innerHeight, port: false };
}

/**
 * What a fixed layer of the fight subtracts from a client rect (the rule of
 * landscapeStage.ts's stageBox, whose answer this is off the box): the corner of
 * its containing block, and its size.
 */
export function battleStage(): { left: number; top: number; width: number; height: number } {
  const el = portEl();
  if (!el || el.clientWidth <= 0) return stageBox();
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: el.clientWidth, height: el.clientHeight };
}

/** The HUD's scale in the box, down to what still fits; its text keeps 12 px (PcBattleHud `.tiny`). */
export const PORT_HUD_MIN = 0.6;
/**
 * That scale: the whole screen's HUD in a window `W` x `H` (PcBattleHud, 0.8 to 1) as a share of that
 * window, in the box `w` x `h`. So a piece of the HUD is as large against the box as against the screen.
 */
export const wholeHudScale = (W: number, H: number): number => Math.max(0.8, Math.min(1, W / 1920, H / 1080));
export const portHudScale = (W: number, H: number, w: number, h: number): number =>
  Math.max(PORT_HUD_MIN, wholeHudScale(W, H) * Math.min(w / W, h / H));

/**
 * How far the chat's folded button stands above its place in a fight (World.svelte), set by PcBattleHud:
 * the unit cards stand under their figures as on the whole screen, and where the first of them
 * reaches the button's place the button stands over it. 0 everywhere else.
 */
export const portChatLift = writable(0);
/** The canvas HUD's (CombatHudScene): its plates' text is 16 px and a canvas has no floor of its own. */
export const PORT_CANVAS_HUD_MIN = 0.75;

/**
 * The turn order in the box: it stands between the cog and the location with the clock (the
 * clock alone in the Arena), all of them at the HUD's scale (PcBattleHud `.gear`, `.meta`). As
 * many turns as fit there; centred where that is free, else pushed clear of them. `extra`: what
 * the row carries beside its turns.
 */
export function turnRowFit(s: { w: number; k: number; pvp: boolean; turns: number; extra: number }): { turns: number; centre: number } {
  const left = (18 + 56 + 12) * s.k;
  const right = s.w - (18 + (s.pvp ? 130 : 96 + 8 + 130) + 12) * s.k;
  // padding and the TURN label, the bigger first diamond; one more diamond with its gap
  const frame = (48 + 22 + 16 + s.extra) * s.k, each = 54 * s.k;
  const turns = Math.max(3, Math.min(s.turns, Math.floor((right - left - frame) / each)));
  const width = frame + turns * each;
  return { turns, centre: Math.max(left + width / 2, Math.min(s.w / 2, right - width / 2)) };
}

/** How long the box takes to fade on the way out of a fight. */
export const PORT_FADE_MS = 200;

/**
 * May a press on the HUD around a fight just leave it, or must it ask first? A fight
 * the server has finished has nothing to forfeit, whatever the screen still plays.
 */
export type LeaveAsk = "tutorial" | "forfeit" | "leave";
export function leaveKind(s: { tutorial: boolean; finished: boolean }): LeaveAsk {
  if (s.tutorial) return "tutorial";
  return s.finished ? "leave" : "forfeit";
}

/**
 * The player's YES: the server settles the forfeit first, and only then the press goes
 * through. A forfeit that was refused leaves the fight standing, its notice saying why;
 * one that found the fight gone has already left it.
 */
export async function confirmLeave(h: { finished: () => boolean; forfeit: () => Promise<void>; inFight: () => boolean; go: () => void }): Promise<void> {
  if (!h.finished()) {
    await h.forfeit();
    if (!h.inFight() || !h.finished()) return;
  }
  h.go();
}

/**
 * Where a fight in the box goes back to: the screen it was started from, which stayed
 * open under it. Only the tutorial's fight goes on in the village, where its next step
 * is, and an event match reloads the Event window it came from.
 */
export type AfterFight = "village" | "event" | "stay";
export function afterFight(s: { tutorial: boolean; trial: boolean }): AfterFight {
  if (s.tutorial) return "village";
  return s.trial ? "event" : "stay";
}
