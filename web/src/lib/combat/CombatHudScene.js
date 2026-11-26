// ===========================================================================
//  CombatHudScene.js — the live-combat HUD: corner controls only, per the
//  developer's own explicit rule (his renders show a dashed placeholder oval
//  labeled "[ dungeon map ]" dead centre — this scene never draws anything
//  there; whatever real battle content sits BEHIND this canvas, transparent
//  and layered on top, owns that space entirely). Built to spec from three
//  reference renders (combat_hud.png / combat_pause.png / combat_quit.png)
//  using ONLY the shared kit's own frame_rect/frame_slot/frame_button 9-slice
//  primitives (equipment/shared.js) — no new frame art, no second stroke/glow
//  for "active" (a highlighted control just re-tints the line it already
//  has, via setTint — the kit's own standing rule).
//
//  Three surfaces:
//    A) the always-visible HUD (gear/time/map top corners, speed+AUTO / 3
//       skill slots bottom corners) — built once in create().
//    B) the PAUSE window (560x340, or 560x122 while the Audio rows below
//       are hidden) — opened by the gear button. NOT the shared buildModal()
//       header component (per spec: no title, no close button) — just
//       createFramedPanel's frame_rect+gradient, built fresh on open/
//       destroyed on close.
//
//       music/sound/onSetSetting below are wired: Battle.svelte passes the
//       stored volumes and writes a change through settingsStore.ts, which the
//       audio engine listens to (421fdb8, 2026-09-08 — until then the mount
//       passed none of the three and the rows changed nothing). Dragging a
//       knob is tracked in create() (pointermove/pointerup); before 2026-09-17
//       only pressing on the track did anything. buildPauseWindow() builds
//       the rows when AUDIO_SETTINGS_ENABLED (true today) and the window
//       shrinks to fit when it is not, rather than showing a control
//       anything in either direction.
//    C) the QUIT-CONFIRM window (460x210) — opened from Pause's own QUIT
//       DUNGEON button, same construction, no title.
//
//  Data in (sceneData, all read fresh in create() then kept live via
//  refreshData()):
//    { images, elapsedSec, mapCurrent, mapTotal, speed, autoUnlocked,
//      autoActive, skills: [{state:'ready'|'cooldown'|'locked', turns?}]x3,
//      music, sound, paused,
//      onSpeed(n), onToggleAuto(), onSetSetting(key,val),
//      onPauseChange(paused), onQuit(),
//      onInstakill(), onSetOneHp(), onForceCrit() }   // all three dev-only,
//      devTools-gated — see KILL_BTN / DEV_ROW2's own comments.
//
//  AUTO's real unlock source (documented here since Sprite Lab has no
//  account context to read it from): `Account.autoplayUnlocked` in
//  src/game/types.ts, a one-time purchase via `GameService.unlockAutoplay()`
//  (src/game/service.ts) gated at battle-start in src/server/manual.ts /
//  src/game/run.ts. The real Battle.svelte screen would pass that boolean in
//  as `autoUnlocked`; this scene never invents/derives it itself.
// ===========================================================================

import {
  GOLD, GOLD_HEX, TEXT_PRIMARY, TEXT_SECONDARY, TEXT_UNIFIED,
  nineFrame, createFramedPanel, buildChip, addOverlayBlocker,
  fitImage, drawPadlock,
} from "../equipment/shared.js";
import { AUDIO_SETTINGS_ENABLED } from "../featureFlags";
import { fightClockText as fmtTime } from "./pcBattle";

// BOD 1 (2026-08-26): this scene used to import the shared kit's own fixed
// DESIGN_W/DESIGN_H (1672x941 — see equipment/shared.js) and boot under
// Scale.FIT, same as every OTHER *Scene.js in this kit. That's correct for
// THOSE scenes: they're all centred, fixed-aspect MODAL panels, where
// Scale.FIT's letterbox gap around the panel is invisible/harmless.
// CombatHudScene is different — its corner controls have to hug the TRUE
// viewport corners of Battle.svelte's own `.battle` (position:fixed;inset:0,
// i.e. whatever aspect ratio the real browser window happens to be), and a
// letterboxed 1672x941 canvas centred inside a differently-shaped container
// left visible gaps between the letterbox edge and the real corner — the
// bug this whole change fixes. Every position below is now derived from the
// LIVE camera size (this.cameras.main.width/height, read fresh in each
// build*() method and in centered()) instead of the fixed design constant —
// see CombatHudScene.svelte's own updated header comment for the matching
// Scale.RESIZE boot config (mirrors BattleSpriteScene.svelte's own proven
// setup) and handleResize() below for what re-derives these on a live
// resize. DESIGN_W/DESIGN_H are no longer imported or re-exported here —
// nothing in this file needs a fixed design space any more, and no other
// file imports them FROM this one (confirmed: every other consumer either
// imports the shared equipment/shared.js constant directly, or has its own
// unrelated scene-local DESIGN_W/DESIGN_H, e.g. equipment/shared.js).
const MUTED_TEXT = "#5c6a80";
const LOCKED_FILL = 0x08101c;
const COOLDOWN_FILL = 0x040a14;
// No third named tint exists in shared.js (GOLD/GOLD_ACTIVE are the kit's
// only two) — "selected" is a genuinely new, combat-only 3rd tier (locked/
// cooldown=GOLD, ready=GOLD_ACTIVE, ready+selected=this), so it's a scene-
// local constant, matching how this file already keeps LOCKED_FILL/
// COOLDOWN_FILL local rather than pushing every one-off color up into the
// shared kit. Still just a setTint() on the frame's own existing line — no
// second stroke/glow, per this file's own standing rule.
const SKILL_SELECTED_TINT = 0xfff3c9;
const GEAR_ICON_TINT = 0x9c9c9c; // same neutral-gray multiply as social/profileLayout.ts's own settings gear — icon_settings.png is bright/oversized relative to icon_home.png at a matched box size

// BOD 1: every RIGHT- or BOTTOM-anchored constant below is now a MARGIN
// (distance from that live edge) instead of an absolute coordinate baked
// against the old fixed 1672x941 design canvas — e.g. TIME_BTN used to say
// `rightX: 1632` (1672 - 40 margin); it now says `marginRight: 40` and each
// build method computes `liveWidth - marginRight - w` itself. LEFT/TOP-
// anchored values (GEAR, SPEED.x, AUTO_BTN.x, KILL_BTN.x, the *.y top
// offsets) are untouched — a left/top margin is already independent of live
// canvas size, so under Scale.RESIZE they need no conversion at all. Every
// one of these margins was mechanically reverse-derived from the ORIGINAL
// design-space constants (1672 - rightX, 941 - y - h) — same pixel result
// as before at exactly the shared kit's own 1672x941 reference size, now
// correct at any other size too.
export const GEAR = { x: 40, y: 34, size: 58, iconBox: 32 };
export const TIME_BTN = { w: 150, h: 50, marginRight: 40, y: 38 };
export const MAP_BTN = { w: 130, h: 50, gap: 12, y: 38 };
export const SPEED = { w: 62, h: 62, gap: 8, x: 40, marginBottom: 40 };
export const AUTO_BTN = { x: 264, w: 104, h: 62, marginBottom: 40 };
/** Locked-AUTO layout, all relative to the button's own centre. The padlock
 *  used to sit at -12 with the label at +15, which read as a lock pinned to
 *  the top edge; the developer asked for it nearer the middle and less solid.
 *  The label shrinks in this state on purpose — locked, "AUTO" is the caption
 *  under a symbol, not the button's own headline, and the lock needs the room
 *  once it moves down. Unlocked it goes back to 18px, dead centre. */
export const AUTO_LOCKED = { lockDy: -7, lockScale: 0.75, lockAlpha: 0.5, textDy: 18, textPx: "14px" };
export const SKILLS = { size: 112, gap: 12, marginRight: 40, marginBottom: 40 };
// Dev-only instakill — not in any of the three reference renders (this
// button doesn't exist in the developer's own spec at all), so its position
// is a fresh design choice rather than a measured one: parked right after
// AUTO_BTN in the same bottom-left grouping, matching Battle.svelte's own
// current corner (gear/speed/auto/instakill all live in ONE corner there).
export const KILL_BTN = { x: 392, w: 62, h: 62, marginBottom: 40 };
// Dev-only "1 HP" + "force crit" — same non-spec, fresh-design-choice status
// as KILL_BTN above (added 2026-08-30, "shorter battles + dev testing
// tools"). Built FROM KILL_BTN's own row rather than sitting in it: a
// THIRD button squeezed into that same row would put the row's own right
// edge at KILL_BTN.x + KILL_BTN.w + gap*2 + w*2 ≈ 594px, which risks
// colliding with the bottom-right skill-slot cluster (SKILLS, 3x112px +
// gaps, right-anchored) on a narrow/mobile-landscape viewport — this screen
// is forced-landscape, so the effective width there can be as low as
// ~600-900px. Parked instead as a SECOND ROW directly above the existing
// speed/auto/kill row (same x as SPEED.x, same 62x62 size, same gap) —
// consistent look, zero collision risk at any viewport this scene supports.
export const DEV_ROW2 = { x: 40, w: 62, h: 62, gap: 8, rowGap: 12 };
/** The landscape stage's edge layout (hudLayout, `edge`): the speed row's gap after the cog. */
export const EDGE = { gearGap: 16 };

/** The fight in the map's rectangle (battlePort.ts): the dev row stands this far up, over the chat's folded button. */
let devLift = 0;
export function setHudDevLift(px) { devLift = px; }

/**
 * The three skill slots at a live canvas size: slot size, each slot's x in
 * data order (0 = leftmost), and the row's y. The one place this is worked
 * out — buildSkillSlots() draws from it and hudHotzones() hit-tests from it.
 *
 * At full size the row is 3 x 112 + 2 x 12 = 360px wide, right-anchored 40px
 * in, so it needs a canvas at least 400px wide. The HUD is NOT rotated with
 * Battle.svelte's portrait `.stage` — it lays out in the real viewport — so a
 * phone held upright gives it 360-414px: at 390 the leftmost slot sat at
 * x -10, visible but partly unclickable, and at every such width the row also
 * lay across the speed/AUTO row in the same bottom band. So:
 *   - the slots shrink to fit between the same 40px margins on both sides;
 *   - when the row would reach the speed/AUTO row, it moves up to sit
 *     directly above that row instead of on top of it.
 * On any canvas where the row fits beside that row (e.g. 844px landscape and
 * wider), nothing changes: 112px slots, bottom-anchored as before.
 */
export function skillRow(liveWidth, liveHeight) {
  const fit = Math.floor((liveWidth - SPEED.x - SKILLS.marginRight - 2 * SKILLS.gap) / 3);
  const size = Math.max(1, Math.min(SKILLS.size, fit));
  const left = liveWidth - SKILLS.marginRight - (3 * size + 2 * SKILLS.gap);
  const bottomRowRight = AUTO_BTN.x + AUTO_BTN.w;
  const y = left < bottomRowRight + SKILLS.gap
    ? liveHeight - SPEED.marginBottom - SPEED.h - SKILLS.gap - size
    : liveHeight - SKILLS.marginBottom - size;
  return { size, y, xs: [0, 1, 2].map((d) => left + d * (size + SKILLS.gap)) };
}

/**
 * Where every always-visible button below the top plates stands, at a live
 * canvas size: the speed row, AUTO, the dev buttons (KILL, 1 HP, CRIT) and
 * the three skill slots. The one place this is worked out - every build*()
 * draws from it and hudHotzones() hit-tests from it.
 *
 * `edge` false (every desktop): the bottom corners, exactly as always - the
 * speed row with AUTO and KILL bottom-left, 1 HP and CRIT above it, the skill
 * row bottom-right (skillRow()).
 *
 * `edge` true: the landscape stage on a phone (landscapeStage.ts), where this
 * HUD is drawn 1.6x and the bottom-corner rows lay across the ally figures
 * (the developer, 2026-10-11: "move the battle HUD so it does not cover the
 * figures; do not change the figures"). The figures stand in the middle of
 * the 1920x1080 field; these go round its edges instead:
 *   - the speed row at the top, beside the cog;
 *   - AUTO in the bottom-left corner, KILL / CRIT / 1 HP stacked above it;
 *   - the skill slots as a column on the right edge, bottom-anchored, the
 *     first skill on top (data order reads top to bottom), shrinking if the
 *     column would reach the top-right plates.
 */
export function hudLayout(liveWidth, liveHeight, edge = false) {
  if (!edge) {
    const speedY = liveHeight - SPEED.marginBottom - SPEED.h;
    const killY = liveHeight - KILL_BTN.marginBottom - KILL_BTN.h - devLift;
    const row2Y = killY - DEV_ROW2.rowGap - DEV_ROW2.h;
    const row = skillRow(liveWidth, liveHeight);
    // in the fight's box no speed row stands here: the dev buttons are one column, over the chat's button, off the figures
    const devAt = (n) => ({ x: DEV_ROW2.x, y: killY - n * (DEV_ROW2.h + DEV_ROW2.rowGap), w: DEV_ROW2.w, h: DEV_ROW2.h });
    return {
      speed: [0, 1, 2].map((i) => ({ x: SPEED.x + i * (SPEED.w + SPEED.gap), y: speedY, w: SPEED.w, h: SPEED.h })),
      auto: { x: AUTO_BTN.x, y: liveHeight - AUTO_BTN.marginBottom - AUTO_BTN.h, w: AUTO_BTN.w, h: AUTO_BTN.h },
      kill: devLift ? devAt(0) : { x: KILL_BTN.x, y: killY, w: KILL_BTN.w, h: KILL_BTN.h },
      sethp1: devLift ? devAt(1) : { x: DEV_ROW2.x, y: row2Y, w: DEV_ROW2.w, h: DEV_ROW2.h },
      forcecrit: devLift ? devAt(2) : { x: DEV_ROW2.x + DEV_ROW2.w + DEV_ROW2.gap, y: row2Y, w: DEV_ROW2.w, h: DEV_ROW2.h },
      // PvP only (onInstalose): the third in the dev row, over the speed row's third
      lose: devLift ? devAt(3) : { x: DEV_ROW2.x + 2 * (DEV_ROW2.w + DEV_ROW2.gap), y: row2Y, w: DEV_ROW2.w, h: DEV_ROW2.h },
      skills: row.xs.map((x) => ({ x, y: row.y, w: row.size, h: row.size })),
    };
  }
  const speedX = GEAR.x + GEAR.size + EDGE.gearGap;
  const speedY = GEAR.y + (GEAR.size - SPEED.h) / 2;
  const autoY = liveHeight - AUTO_BTN.marginBottom - AUTO_BTN.h;
  const above = (n) => autoY - n * (DEV_ROW2.h + DEV_ROW2.rowGap); // the n-th button stacked over AUTO
  const top = TIME_BTN.y + TIME_BTN.h + SKILLS.gap; // under the top-right plates
  const fit = Math.floor((liveHeight - SKILLS.marginBottom - top - 2 * SKILLS.gap) / 3);
  const size = Math.max(1, Math.min(SKILLS.size, fit));
  const skillX = liveWidth - SKILLS.marginRight - size;
  const lastY = liveHeight - SKILLS.marginBottom - size;
  const left = SPEED.x; // the bottom-left corner's own margin (AUTO_BTN.x is its place AFTER the speed row)
  return {
    speed: [0, 1, 2].map((i) => ({ x: speedX + i * (SPEED.w + SPEED.gap), y: speedY, w: SPEED.w, h: SPEED.h })),
    auto: { x: left, y: autoY, w: AUTO_BTN.w, h: AUTO_BTN.h },
    kill: { x: left, y: above(1), w: KILL_BTN.w, h: KILL_BTN.h },
    forcecrit: { x: left, y: above(2), w: DEV_ROW2.w, h: DEV_ROW2.h },
    sethp1: { x: left, y: above(3), w: DEV_ROW2.w, h: DEV_ROW2.h },
    lose: { x: left, y: above(4), w: DEV_ROW2.w, h: DEV_ROW2.h },
    skills: [0, 1, 2].map((d) => ({ x: skillX, y: lastY - (2 - d) * (size + SKILLS.gap), w: size, h: size })),
  };
}

// Design-space {x,y,w,h,id} rects for every ALWAYS-VISIBLE HUD button — the
// single source both this scene's OWN Phaser hit-zones (native pointerdown,
// used only while paused/confirm has the whole canvas capturing input — see
// CombatHudScene.svelte's own header comment) and the wrapper's small DOM
// hit-zones (used the REST of the time, so clicks over the empty middle of
// this transparent canvas pass through to whatever real battle content sits
// behind it) both derive from — they can never drift apart.
//
// `devTools` gates the instakill zone — mirrors ShopScene.js's own
// `if (this.account.devTools) { items.push(...) }` pattern, just applied to
// zone-building instead of item-building. Must be a PARAMETER (not read from
// scene data) because this function runs once at boot, before the scene
// itself exists — CombatHudScene.svelte passes its own `devTools` prop in.
//
// `interactiveSkills` gates the 3 skill zones the same way. Unlike gear
// (always interactive, opt-in only decides WHAT a click does — there's a
// sensible default, openPause()), there's no sensible default action for a
// skill slot, so Sprite Lab (which never sets onSkillClick) gets no hotzone
// at all here, matching CombatHudScene.js's own buildSkillSlots() choice to
// skip .setInteractive() entirely rather than wire it to a no-op.
// BOD 1: now takes the LIVE canvas size explicitly — under Scale.RESIZE
// there's no fixed design space left to compute these against implicitly.
// The Svelte wrapper reads `canvasEl.getBoundingClientRect()` (the canvas's
// own CSS box, 1:1 with these zones' units now that Scale.RESIZE removed
// the old Scale.FIT scale factor) for liveWidth/liveHeight; this scene's own
// native hit-zones (built inside the class, while a window has full canvas
// capture) read `this.cameras.main.width/height` — same live numbers, two
// different call sites, by construction never able to drift apart from
// what's actually drawn since every build*() method below computes its own
// positions from the identical margin constants.
// `devLose` adds the dev LOSE zone - a PvP battle only, where the host passes
// onInstalose (the developer, 2026-10-12); it needs devTools as well.
// `showGear` false: the cog is PcBattleHud's, in the fight's box.
export function hudHotzones(liveWidth, liveHeight, devTools = false, interactiveSkills = false, showSpeedAuto = true, edge = false, devLose = false, showGear = true) {
  const zones = showGear ? [{ id: "gear", x: GEAR.x, y: GEAR.y, w: GEAR.size, h: GEAR.size }] : [];
  const L = hudLayout(liveWidth, liveHeight, edge);
  // no speed row and no AUTO where they are not drawn (showSpeedAuto, Try Spells): nothing to press there
  if (showSpeedAuto) {
    L.speed.forEach((r, i) => zones.push({ id: `speed${i + 1}`, ...r }));
    zones.push({ id: "auto", ...L.auto });
  }
  if (devTools) {
    zones.push({ id: "instakill", ...L.kill });
    // the dev row above it - see DEV_ROW2's own comment for why
    zones.push({ id: "sethp1", ...L.sethp1 });
    zones.push({ id: "forcecrit", ...L.forcecrit });
    if (devLose) zones.push({ id: "lose", ...L.lose });
  }
  if (interactiveSkills) {
    // hudLayout() - the same geometry buildSkillSlots() draws, in data order.
    L.skills.forEach((r, d) => zones.push({ id: `skill${d}`, ...r }));
  }
  return zones;
}

// h collapses to 122 (30 top margin + 62 button height + 30 bottom margin —
// the same 30px the button row already used below) when AUDIO_SETTINGS_
// ENABLED is false: with the two Audio slider rows skipped, RESUME/QUIT
// DUNGEON are the window's only content, so the window shrinks to fit them
// instead of leaving an empty gap above a bottom-anchored button row.
const PAUSE_WIN = { w: 560, h: AUDIO_SETTINGS_ENABLED ? 340 : 122 };
// A fight's own controls keep the lit line they had (the developer, 2026-10-31:
// the fight does not change); the UI around them moved to antique gold.
const GOLD_ACTIVE = 0xffe9a8;
// The settings and quit windows are the UI's, not the fight's: the PC layout's button (app.css --obsidian-*,
// smoked glass since 2026-11-09, nearly opaque since 2026-11-11: navy, one pale line) and its window (ui/pcKit.css --ob-win,
// --ob-frame-gold). Both nearly opaque, like the DOM's.
const OBSIDIAN = { top: 0x283650, bottom: 0x101828, topA: 0.94, bottomA: 0.96, word: "#f6e2ae", line: 0xdce8ff, lineA: 0.45, knob: 0xeec778 };
const KIT_WIN = { top: 0x0a1426, bottom: 0x060d1b, alpha: 0.95, line: 0xdce8ff, lineA: 0.34 };
const CONFIRM_WIN = { w: 460, h: 210 };
/**
 * The Arena's forfeit confirm: the shared DOM Confirm's COMPACT window
 * (ui/Confirm.svelte) drawn here - a title and YES / NO, no body. It stays in
 * this scene rather than mounting the DOM one, because while the pause window
 * is up the whole HUD canvas takes the pointer, and Phaser reads a press on a
 * DOM window over it as a press on the canvas too (every DOM element over a
 * live Phaser canvas has to stop the press).
 */
const FORFEIT_WIN = { w: 440, h: 200, titleY: 54, btn: { w: 170, h: 58, pad: 30, bottom: 82 } };

/** What the pause window's second button leaves: the dungeon (PvE), or the
 *  match, as a loss (the Arena - `quitKind: "forfeit"`). */
function quitLabelOf(quitKind) {
  return quitKind === "forfeit" ? "FORFEIT" : "QUIT DUNGEON";
}

// BOD 1: centred on the LIVE camera size now, not the old fixed DESIGN_W/H —
// both call sites (buildPauseWindow/buildConfirmWindow) pass
// this.cameras.main.width/height explicitly.
function centered(liveWidth, liveHeight, w, h) {
  return { x: Math.round((liveWidth - w) / 2), y: Math.round((liveHeight - h) / 2) };
}

/** How far an OVER-the-frame overlay must be inset, and how round its own
 *  corner must be, to leave the frame's gold line fully intact. Both are
 *  MEASURED against the real assets + a simulation of Phaser's own 9-slice,
 *  not derived — see darkenInterior() below for the numbers.
 *
 *  These are deliberately NOT the kit's FRAME_FILL_INSET/FRAME_FILL_RADIUS
 *  (4 / 6). Those are for a fill drawn UNDER a frame, where landing on the
 *  line is harmless because the frame paints over it afterwards. This is the
 *  opposite case and needs its own pair. */
const FRAME_OVERLAY_INSET = 6;
const FRAME_OVERLAY_RADIUS = 8;

/** Darken a frame's own already-baked interior — draws AFTER the frame (so
 *  it paints on top of it). Used for AUTO-locked / skill-cooldown /
 *  skill-locked.
 *
 *  Both defaults are measured, and both had to be, in two rounds:
 *
 *  INSET. The gold line occupies exactly x = 4..5 on every frame asset in
 *  the kit (frame_button, _active, frame_slot, frame_rect — all identical),
 *  so a fill inset by the kit's own 4 starts ON the line's first column and,
 *  being opaque, erases it. Simulated against the real 9-slice: at inset 4
 *  the AUTO button's line survived on 0 of its 62 rows and 0 of its 104
 *  columns — the whole border, every side. 6 is the first inset that clears
 *  it (5 still touches the line's second column). Restores 52/52 rows and
 *  94/94 columns, byte-identical to the bare frame.
 *
 *  RADIUS. Fixing the inset alone was not enough, and the first attempt got
 *  this wrong by deriving `FRAME_LINE_RADIUS - inset`, which makes the
 *  corner SHARPER as the inset grows — backwards. A squarer corner reaches
 *  FURTHER into the frame's own arc, so the straight runs came back while
 *  the corners stayed eaten: measured over the four 26x26 corner tiles, a
 *  bare button has 300 line pixels there, and inset 6 with that derived
 *  radius (4) left only 272. Swept inset x radius on the real geometry:
 *  at inset 6 anything from radius 7 up restores all 300. 8 is used — one
 *  past the minimum, and the value whose own arc centre (6+8=14) sits
 *  closest to the frame line's own, so the two curves read as concentric
 *  rather than merely non-overlapping.
 *
 *  Both are parameters rather than hardcoded so an unusual frame can still
 *  override them, but every call site in this file uses the defaults —
 *  there is no good reason for an overlay in this kit to want anything
 *  else. */
function darkenInterior(scene, group, x, y, w, h, color, alpha = 1,
                        inset = FRAME_OVERLAY_INSET, radius = FRAME_OVERLAY_RADIUS) {
  const fx = x + inset, fy = y + inset;
  const fw = w - inset * 2, fh = h - inset * 2;
  const g = scene.add.graphics();
  g.fillStyle(color, alpha);
  g.fillRoundedRect(fx, fy, fw, fh, Math.max(0, radius));
  if (group) group.add(g);
  return g;
}

/** The same padlock the profile's achievement tiles draw (Graphics — no
 *  lock asset exists in any icon folder), scaled to whatever centre/size is
 *  given so it reads correctly on both a 112px skill slot and a 62px AUTO
 *  button. */
/** The map plate's text, or null for "don't draw a map plate at all".
 *  `mapLabel` (a ready-made coordinate like "1-3", or null) wins when the
 *  caller passes one; the MAP n / n wording is the pre-existing fallback for
 *  a caller that only knows mapCurrent/mapTotal. */
function mapTextOf(d) {
  if (d.mapLabel !== undefined) return d.mapLabel;
  return `MAP ${d.mapCurrent ?? 1} / ${d.mapTotal ?? 1}`;
}

export class CombatHudScene extends Phaser.Scene {
  constructor() {
    super("CombatHud");
  }

  init(data) {
    this.data0 = data || {};
    this._report = [];
    this.paused = !!this.data0.paused;
  }

  /** Whether the quit-confirm window is currently up — the wrapper's own
   *  onPauseChange forwarding reads this (not a separate tracked boolean,
   *  which could drift from the real group's own lifecycle). */
  get confirmOpen() {
    return !!this.confirmGroup;
  }

  report(name, asset, x, y, w, h) {
    this._report.push({ name, asset, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) });
  }

  /** hudLayout() at the live camera size; `edgeLayout` (scene data) asks for
   *  the landscape stage's edge layout - see hudLayout's own comment. */
  layout() {
    return hudLayout(this.cameras.main.width, this.cameras.main.height, !!this.data0.edgeLayout);
  }

  create() {
    const images = this.data0.images || {};
    for (const [key, img] of Object.entries(images)) {
      if (!this.textures.exists(key)) this.textures.addImage(key, img);
    }

    this.hudGroup = this.add.container(0, 0);
    // Skill slots get their OWN container, separate from hudGroup, so their
    // visibility can be toggled independently (Battle.svelte hides them
    // during autoplay — see refreshData()'s showSkills handling below —
    // while gear/speed/auto/instakill stay visible the whole time).
    this.skillGroup = this.add.container(0, 0);
    this.pauseGroup = null;
    this.confirmGroup = null;

    this.buildHud();

    if (this.paused) this.openPause();

    // BOD 1: react to Phaser's own Scale-Manager resize event — the SAME
    // hook equipment/shared.js's own addOverlayBlocker() already listens to
    // (`scene.scale.on("resize", ...)`), confirmed already wired up and
    // battle-tested elsewhere in this exact file's own import chain. Every
    // corner control gets rebuilt (not repositioned in place) at the new
    // live size — see handleResize()'s own comment for why a full rebuild,
    // matching BattleSpriteScene.svelte's own reference pattern of never
    // touching game.scale itself here, only this scene's own app-level
    // layout.
    this.scale.on("resize", this.handleResize, this);
    // The Scale Manager is the GAME's, and the game outlives this scene (keptGame.ts parks it for the
    // next battle). `scene.remove()` - how a parked game loses its scene - fires "destroy", never
    // "shutdown": unhooked on shutdown alone, the dead scene's handleResize stayed on the kept game and
    // threw on the next battle's first resize (2026-11-11), and that battle's HUD went wrong with it.
    const unhook = () => this.scale?.off("resize", this.handleResize, this);
    this.events.once("shutdown", unhook);
    this.events.once("destroy", unhook);

    // Pause-window slider dragging, on the scene's own input plugin — the same
    // construction as SettingsScene. buildSliderRow()'s comment always said the
    // drag was tracked here, but nothing was: pressing on a track set the value
    // under the pointer, and moving with the button held did nothing.
    this._onSliderMove = (p) => { if (this._drag && p.isDown) this.applySliderPointer(p.x); };
    this._onSliderUp = () => { this._drag = null; };
    this.input.on("pointermove", this._onSliderMove);
    this.input.on("pointerup", this._onSliderUp);
    this.events.once("shutdown", () => {
      this.input.off("pointermove", this._onSliderMove);
      this.input.off("pointerup", this._onSliderUp);
    });

    if (import.meta?.env?.DEV) console.table(this._report);
  }

  /** Builds every ALWAYS-VISIBLE corner control fresh, from whatever the
   *  CURRENT live camera size is right now — called once from create(), and
   *  again (after destroying the previous groups) from handleResize() on a
   *  live resize. Reads this.data0 directly rather than taking parameters:
   *  a resize never changes the underlying speed/skills/auto DATA, only
   *  where it's drawn, so re-reading whatever's already current in
   *  this.data0 here is correct, not a staleness risk (refreshData() below
   *  is what keeps this.data0 itself up to date). */
  buildHud() {
    this._report = [];
    if (this.data0.showGear !== false) this.buildGear();
    // TIME/MAP is opt-OUT (default true) so Sprite Lab's existing usage —
    // which never sets it — is unaffected. Battle.svelte sets it false: it
    // isn't among the four named corner controls (gear/speed/auto/
    // instakill).
    if (this.data0.showTimeMap !== false) this.buildTimeMap();
    // the speed row and AUTO are opt-out (2026-10-08): Try Spells has its own speeds in its bar, and these
    // stood over the figure in ally slot 1
    if (this.data0.showSpeedAuto !== false) this.buildSpeedAuto();
    else { this.speedFrames = []; this.speedTexts = []; }
    // Skill slots are ALWAYS built now (unlike TIME/MAP) — Battle.svelte
    // needs to toggle their visibility live (autoOn flips mid-battle on an
    // already-booted scene, and showTimeMap/devTools-style build-time gating
    // can't react to that), so the frames must exist from boot; only
    // VISIBILITY is conditional, via the same refreshData() path every other
    // live-updated field already uses.
    this.buildSkillSlots();
    this.skillGroup.setVisible(this.data0.showSkills !== false);
    this.buildInstakill();
    this.buildDevRow2();
  }

  /** BOD 1 — the actual resize reaction. Every corner control here is a
   *  handful of disparate Text/NineSlice/Graphics objects with no single
   *  shared "reposition yourself" hook, so — mirroring BattleSpriteScene's
   *  own resize-reaction pattern of recomputing rather than incrementally
   *  patching — this destroys and rebuilds them from scratch at the new live
   *  size, via the SAME buildHud() create() itself already uses, so a resize
   *  can never produce a layout that diverges from a fresh boot at that same
   *  size. An open pause/quit-confirm window is rebuilt too (recentred),
   *  WITHOUT going through the public open*()/close*() methods — those fire
   *  the onPauseChange/onConfirmChange callbacks, which must NOT re-fire
   *  just because the window's own position changed under it. */
  handleResize() {
    // a scene already destroyed has nothing to lay out (its display list is gone): never throw from here
    if (!this.sys?.displayList) return;
    // hudGroup.destroy(true) below recursively destroys whatever _autoLock/
    // _autoDim Graphics objects refreshAuto() had added to it — drop these
    // now-dangling references before buildHud() -> buildSpeedAuto() ->
    // refreshAuto() runs again, so its own destroy-the-previous-overlay
    // guard doesn't have to rely on Phaser's double-destroy being a safe
    // no-op (it is, but this is cheap and removes the doubt entirely).
    this._autoLock = null;
    this._autoDim = null;
    this.hudGroup.destroy(true);
    this.hudGroup = this.add.container(0, 0);
    this.skillGroup.destroy(true);
    this.skillGroup = this.add.container(0, 0);
    this.buildHud();
    if (this.pauseGroup) { this.destroyPauseWindow(); this.buildPauseWindow(); }
    if (this.confirmGroup) { this.destroyConfirmWindow(); this.buildConfirmWindow(); }
  }

  // ------------------------------------------------------------- top-left

  buildGear() {
    const { x, y, size, iconBox } = GEAR;
    const frame = nineFrame(this, x, y, size, size, "frame_slot").setTint(GOLD);
    this.hudGroup.add(frame);
    if (this.textures.exists("icon_settings")) {
      const icon = this.add.image(x + size / 2, y + size / 2, "icon_settings").setOrigin(0.5).setTint(GEAR_ICON_TINT);
      fitImage(icon, iconBox);
      this.hudGroup.add(icon);
    }
    frame.setInteractive({ useHandCursor: true });
    frame.on("pointerdown", () => this.clickHotzone("gear"));
    this.report("gear (settings)", "frame_slot.png + icon_settings.png", x, y, size, size);
  }

  // ------------------------------------------------------------ top-right

  /** Same design as ShopScene's own "Resets in HH:MM:SS" — frame_button,
   *  Cinzel 700, gold — per the spec's own "use the time design already in
   *  the game, same frame/font/size". */
  buildTimeMap() {
    const W = this.cameras.main.width; // BOD 1: live, not the old fixed DESIGN_W
    const timeX = W - TIME_BTN.marginRight - TIME_BTN.w;
    const timeFrame = nineFrame(this, timeX, TIME_BTN.y, TIME_BTN.w, TIME_BTN.h, "frame_button").setTint(GOLD);
    this.hudGroup.add(timeFrame);
    this.timeText = this.add.text(timeX + TIME_BTN.w / 2, TIME_BTN.y + TIME_BTN.h / 2, fmtTime(this.data0.elapsedSec), {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "20px", color: GOLD_HEX,
    }).setOrigin(0.5);
    this.hudGroup.add(this.timeText);
    this.report("time", "frame_button.png", timeX, TIME_BTN.y, TIME_BTN.w, TIME_BTN.h);

    // The map plate is OPTIONAL, unlike the clock: `mapLabel === null` means
    // "this fight has no map coordinate at all" (PvP), and then nothing is
    // built here — the clock keeps its own place, since elapsed time is still
    // meaningful there. `mapLabel === undefined` (Sprite Lab, which never
    // passes one) falls back to the original MAP n / n wording, so that
    // caller is untouched.
    const label = mapTextOf(this.data0);
    if (label !== null) {
      const mapX = timeX - MAP_BTN.gap - MAP_BTN.w;
      const mapFrame = nineFrame(this, mapX, MAP_BTN.y, MAP_BTN.w, MAP_BTN.h, "frame_button").setTint(GOLD);
      this.hudGroup.add(mapFrame);
      this.mapText = this.add.text(mapX + MAP_BTN.w / 2, MAP_BTN.y + MAP_BTN.h / 2, label, {
        fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "16px", color: TEXT_SECONDARY,
      }).setOrigin(0.5);
      this.hudGroup.add(this.mapText);
      this.report("map", "frame_button.png", mapX, MAP_BTN.y, MAP_BTN.w, MAP_BTN.h);
    }
  }

  // ------------------------------------------------------------ bottom-left

  buildSpeedAuto() {
    const L = this.layout(); // BOD 1: the live size - and the stage's edge layout where it is on
    this.speedFrames = [];
    this.speedTexts = [];
    for (let i = 0; i < 3; i++) {
      const n = i + 1;
      const { x, y: speedY } = L.speed[i];
      const frame = nineFrame(this, x, speedY, SPEED.w, SPEED.h, "frame_button");
      this.hudGroup.add(frame);
      const label = this.add.text(x + SPEED.w / 2, speedY + SPEED.h / 2, `${n}×`, {
        fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "20px", color: TEXT_SECONDARY,
      }).setOrigin(0.5);
      this.hudGroup.add(label);
      frame.setInteractive({ useHandCursor: true });
      frame.on("pointerdown", () => this.clickHotzone(`speed${n}`));
      this.speedFrames.push(frame);
      this.speedTexts.push(label);
      this.report(`speed ${n}x`, "frame_button.png", x, speedY, SPEED.w, SPEED.h);
    }
    this.refreshSpeed(this.data0.speed ?? 1);

    // AUTO — its own state machine (locked / off / on), separate from the
    // speed row above it, per spec's explicit "no play icon, just the text
    // AUTO". this.autoY is stashed on the instance (not just a local)
    // since refreshAuto() below — called both here and later from
    // refreshData() on a live prop change, long after this local goes out of
    // scope — needs the SAME y this frame was actually built at.
    this.autoX = L.auto.x;
    this.autoY = L.auto.y;
    this.autoFrame = nineFrame(this, this.autoX, this.autoY, AUTO_BTN.w, AUTO_BTN.h, "frame_button");
    this.hudGroup.add(this.autoFrame);
    this.autoText = this.add.text(this.autoX + AUTO_BTN.w / 2, this.autoY + AUTO_BTN.h / 2, "AUTO", {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "18px", color: TEXT_SECONDARY,
    }).setOrigin(0.5);
    this.hudGroup.add(this.autoText);
    this.autoFrame.setInteractive({ useHandCursor: true });
    this.autoFrame.on("pointerdown", () => this.clickHotzone("auto"));
    this.report("AUTO", "frame_button.png", this.autoX, this.autoY, AUTO_BTN.w, AUTO_BTN.h);
    this.refreshAuto(this.data0.autoUnlocked, this.data0.autoActive);
  }

  refreshSpeed(speed) {
    this.speed = speed;
    this.speedFrames.forEach((frame, i) => {
      const active = i + 1 === speed;
      frame.setTint(active ? GOLD_ACTIVE : GOLD);
      this.speedTexts[i].setColor(active ? "#f5d696" : TEXT_SECONDARY);
    });
  }

  refreshAuto(unlocked, active) {
    if (!this.autoFrame) return; // not built (showSpeedAuto false)
    if (this._autoLock) { this._autoLock.destroy(); this._autoLock = null; }
    if (this._autoDim) { this._autoDim.destroy(); this._autoDim = null; }
    // BOD 1: this.autoY (set in buildSpeedAuto()) replaces the old fixed
    // AUTO_BTN.y — this method can run again later from refreshData() (a
    // live autoUnlocked/autoActive prop change), long after buildSpeedAuto's
    // own local var is gone, so the live y has to be read off the instance.
    const x = this.autoX, y = this.autoY;
    if (!unlocked) {
      this.autoFrame.setTint(GOLD);
      // Reported by the developer as "the AUTO frame only has a top and a
      // bottom" — it was in fact gone on all four sides, then still eaten at
      // the corners after a first, partial fix. Both are darkenInterior's own
      // inset/radius defaults now; see its comment for the measurements.
      // Predates e12f508 (its parent has the identical call) — introduced
      // with darkenInterior itself, in 12d9f80.
      this._autoDim = darkenInterior(this, this.hudGroup, x, y, AUTO_BTN.w, AUTO_BTN.h, LOCKED_FILL);
      this._autoLock = drawPadlock(this, this.hudGroup,
        x + AUTO_BTN.w / 2, y + AUTO_BTN.h / 2 + AUTO_LOCKED.lockDy,
        { scale: AUTO_LOCKED.lockScale, alpha: AUTO_LOCKED.lockAlpha });
      this.autoText.setColor(MUTED_TEXT).setFontSize(AUTO_LOCKED.textPx)
        .setPosition(x + AUTO_BTN.w / 2, y + AUTO_BTN.h / 2 + AUTO_LOCKED.textDy);
      // The label was BUILT before this method ever runs, so inside hudGroup it
      // sits below the dim rectangle this method adds — which is opaque and
      // covers the whole button interior. Found by pixel-scanning a real locked
      // button and finding no text pixels at all: the "AUTO" caption existed in
      // the scene the entire time and was simply painted over. Container order
      // is what decides here (a Container child's own depth is ignored), so the
      // label is lifted back to the top after the dim/lock are in place.
      this.hudGroup.bringToTop(this.autoText);
    } else {
      this.autoFrame.setTint(active ? GOLD_ACTIVE : GOLD);
      this.autoText.setColor(active ? "#f5d696" : TEXT_SECONDARY).setFontSize("18px")
        .setPosition(x + AUTO_BTN.w / 2, y + AUTO_BTN.h / 2);
    }
  }

  /** Dev-only instakill — `if (this.account.devTools)`-style gate, same as
   *  ShopScene.js's own test-currency/test-gear cards, just for one button
   *  instead of a card list. No icon asset exists for this (it's new, not
   *  in any reference render) — plain text, matching AUTO's own text-only
   *  treatment rather than guessing at emoji-glyph support in a WebGL
   *  Phaser Text object. */
  buildInstakill() {
    if (!this.data0.devTools) return;
    const { x, y, w, h } = this.layout().kill; // BOD 1: the live size - and the stage's edge layout
    const frame = nineFrame(this, x, y, w, h, "frame_button").setTint(GOLD);
    this.hudGroup.add(frame);
    const label = this.add.text(x + w / 2, y + h / 2, "KILL", {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "15px", color: TEXT_SECONDARY,
    }).setOrigin(0.5);
    this.hudGroup.add(label);
    frame.setInteractive({ useHandCursor: true });
    frame.on("pointerdown", () => this.clickHotzone("instakill"));
    this.report("instakill (dev)", "frame_button.png", x, y, w, h);
  }

  /** Dev-only — "1 HP" (set every living enemy to 1 HP) and "CRIT" (arm the
   *  next attack as a guaranteed crit). Built FROM buildInstakill()'s own
   *  construction for a consistent look (same frame_button/GOLD tint/Cinzel
   *  700 text), parked in a second row directly above it — see DEV_ROW2's
   *  own comment for why a second row instead of extending that one. */
  buildDevRow2() {
    if (!this.data0.devTools) return;
    const L = this.layout(); // live, same convention as buildInstakill()
    const defs = [
      { id: "sethp1", label: "1 HP" },
      { id: "forcecrit", label: "CRIT" },
      // PvP only: end the match now as a loss, to see the defeat screen
      ...(this.data0.onInstalose ? [{ id: "lose", label: "LOSE" }] : []),
    ];
    defs.forEach((def, i) => {
      const { x, y } = L[def.id];
      const frame = nineFrame(this, x, y, DEV_ROW2.w, DEV_ROW2.h, "frame_button").setTint(GOLD);
      this.hudGroup.add(frame);
      const label = this.add.text(x + DEV_ROW2.w / 2, y + DEV_ROW2.h / 2, def.label, {
        fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "13px", color: TEXT_SECONDARY,
      }).setOrigin(0.5);
      this.hudGroup.add(label);
      frame.setInteractive({ useHandCursor: true });
      frame.on("pointerdown", () => this.clickHotzone(def.id));
      this.report(`${def.label} (dev)`, "frame_button.png", x, y, DEV_ROW2.w, DEV_ROW2.h);
    });
  }

  // ----------------------------------------------------------- bottom-right

  buildSkillSlots() {
    // Live geometry from hudLayout() (skillRow() on a desktop - see its
    // comment: the slots shrink and move up on a narrow canvas). Stashed on
    // the instance (each slot's x/y, this.skillSize) since refreshSkills()
    // below is also called later from
    // refreshData() on a live skills-prop change, long after this method's
    // own locals are gone.
    const slots = this.layout().skills;
    this.skillSize = slots[0].w;
    this.skillFrames = [];
    this.skillOverlays = []; // {x, y, extra[]} per slot, torn down/rebuilt on refresh
    slots.forEach(({ x, y, w, h }, i) => {
      const frame = nineFrame(this, x, y, w, h, "frame_slot");
      this.skillGroup.add(frame);
      this.skillFrames.push(frame); // data order: index 0 = leftmost (topmost in the edge layout)
      this.skillOverlays.push({ x, y, extra: [] });
      this.report(`skill slot ${i + 1}`, "frame_slot.png", x, y, w, h);
    });
    // Interactivity is opt-in on EXISTENCE (not just click behaviour, unlike
    // gear) — see hudHotzones()'s own comment on why. this.skillFrames is in
    // data order (0=leftmost), so forEach's own index IS the data index.
    if (this.data0.onSkillClick) {
      this.skillFrames.forEach((frame, dataIndex) => {
        frame.setInteractive({ useHandCursor: true });
        frame.on("pointerdown", () => this.clickHotzone(`skill${dataIndex}`));
      });
    }
    this.refreshSkills(this.data0.skills || []);
  }

  refreshSkills(skills) {
    for (let i = 0; i < 3; i++) {
      const frame = this.skillFrames[i];
      const ov = this.skillOverlays[i];
      ov.extra.forEach((o) => o.destroy());
      ov.extra = [];
      const s = skills[i] || { state: "locked" };
      const size = this.skillSize;
      const x = ov.x, y = ov.y, cx = x + size / 2, cy = y + size / 2; // live, from hudLayout()

      if (s.state === "ready") {
        // `busy` = the battle's attack sequence is still playing out — the
        // slot is temporarily not clickable. Rendered as plain-gold frame +
        // a light dark wash: visibly "off" but distinct from cooldown (no
        // number) and locked (no padlock). Purely visual — the gate itself
        // lives in Battle.svelte's pickSkill/pickTarget guards.
        frame.setTint(s.busy ? GOLD : s.selected ? SKILL_SELECTED_TINT : GOLD_ACTIVE);
        const icon = this.skillIcon(s, cx, cy, size, ov);
        if (s.busy) {
          ov.extra.push(darkenInterior(this, this.skillGroup, x, y, size, size, COOLDOWN_FILL, 0.5));
        }
        // the spell's name stands in until its icon has been painted
        if (!icon && s.label) {
          const lbl = this.add.text(cx, y + 14, s.label, {
            fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "12px", color: GOLD_HEX,
            align: "center", wordWrap: { width: size - 14, useAdvancedWrap: true },
          }).setOrigin(0.5, 0);
          this.skillGroup.add(lbl);
          ov.extra.push(lbl);
        }
      } else if (s.state === "cooldown") {
        frame.setTint(GOLD);
        const icon = this.skillIcon(s, cx, cy, size, ov);
        ov.extra.push(darkenInterior(this, this.skillGroup, x, y, size, size, COOLDOWN_FILL, icon ? 0.62 : 0.82));
        if (!icon && s.label) {
          const lbl = this.add.text(cx, y + 14, s.label, {
            fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "12px", color: TEXT_SECONDARY,
            align: "center", wordWrap: { width: size - 14, useAdvancedWrap: true },
          }).setOrigin(0.5, 0);
          this.skillGroup.add(lbl);
          ov.extra.push(lbl);
        }
        const num = this.add.text(cx, cy + 6, `${s.turns ?? 0}`, {
          fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "30px", color: GOLD_HEX,
        }).setOrigin(0.5);
        this.skillGroup.add(num);
        ov.extra.push(num);
      } else {
        frame.setTint(GOLD);
        ov.extra.push(darkenInterior(this, this.skillGroup, x, y, size, size, LOCKED_FILL));
        ov.extra.push(drawPadlock(this, this.skillGroup, cx, cy, { scale: 1.1 }));
      }
    }
  }

  /** The spell's socket in its slot's opening (~6 % in, inside the frame's gold line), or null until it is painted. */
  skillIcon(s, cx, cy, size, ov) {
    if (!s.iconKey) return null;
    if (!this.textures.exists(s.iconKey) && s.iconCanvas) this.textures.addCanvas(s.iconKey, s.iconCanvas);
    if (!this.textures.exists(s.iconKey)) return null;
    const icon = this.add.image(cx, cy, s.iconKey).setOrigin(0.5).setDisplaySize(size * 0.88, size * 0.88);
    this.skillGroup.add(icon);
    ov.extra.push(icon);
    return icon;
  }

  // ------------------------------------------------------------------- B) pause

  openPause() {
    if (this.pauseGroup) return;
    this.paused = true;
    this.data0.onPauseChange?.(true);
    this.buildPauseWindow();
  }

  /** BOD 1: split out of openPause() so handleResize() can rebuild the
   *  window's own frame/sliders/buttons at a new live size WITHOUT re-firing
   *  onPauseChange (the game isn't newly pausing, it's already paused — only
   *  its ON-SCREEN POSITION needs to move). openPause() itself still owns
   *  the paused/onPauseChange side effects; this is purely the visuals. */
  buildPauseWindow() {
    const W = this.cameras.main.width, H = this.cameras.main.height; // BOD 1: live, not the old fixed DESIGN_W/H
    const { x, y } = centered(W, H, PAUSE_WIN.w, PAUSE_WIN.h);
    // BOD 1 fix: this._pauseRect is what the blocker's click-outside check
    // (below) reads LIVE — updated on every rebuild (including a resize) so
    // that check never uses a stale panel position after the panel recentres.
    this._pauseRect = { x, y, w: PAUSE_WIN.w, h: PAUSE_WIN.h };
    this.pauseGroup = this.add.container(0, 0);
    this.pauseGroup.setDepth(1000);

    // BOD 1 fix (real crash found in live resize testing): the blocker is
    // now created ONCE and left alive across a resize — never destroyed and
    // recreated by handleResize() the way pauseGroup's own visual content is.
    // addOverlayBlocker() (equipment/shared.js) already keeps the blocker
    // correctly sized via its OWN "resize" listener; destroying it inside
    // handleResize() — itself a "resize" listener — raced Phaser's own
    // event-emitter iteration: destroying the blocker mid-dispatch didn't
    // stop that SAME dispatch from still invoking the blocker's now-stale
    // onResize closure afterward (looks like the emitter iterates a
    // snapshot taken at emit-start, not the live, just-mutated list), which
    // then called `.setSize()` on an already-destroyed Rectangle and threw
    // "Cannot read properties of null (reading 'setSize')" inside Phaser's
    // own Rectangle.setSize. No prior scene using addOverlayBlocker() ever
    // destroyed its own blocker in response to the SAME resize event the
    // blocker itself listens to, so this interaction never came up before
    // CombatHudScene's own handleResize(). Fix: leave the blocker's own
    // lifecycle out of every resize-triggered rebuild entirely — only
    // closePause() ever destroys it now (see below).
    if (!this.pauseBlocker) {
      this.pauseBlocker = addOverlayBlocker(this, 999);
      this.pauseBlocker.on("pointerdown", (p) => {
        // only a click OUTSIDE the panel resumes — the panel's own children
        // (sliders/buttons) sit above this blocker in add order, so a click
        // that actually landed on one of them never reaches here at all;
        // this guard exists for clicks in the transparent gap around the
        // panel. Reads this._pauseRect LIVE (not closed-over x/y) so a
        // resize-driven recentre is reflected immediately.
        const r = this._pauseRect;
        if (!r) return;
        if (p.x < r.x || p.x > r.x + r.w || p.y < r.y || p.y > r.y + r.h) this.closePause();
      });
    }

    this.windowFrame(this.pauseGroup, x, y, PAUSE_WIN.w, PAUSE_WIN.h);
    if (AUDIO_SETTINGS_ENABLED) {
      this.pauseGroup.add(this.add.text(x + PAUSE_WIN.w / 2, y + 30, "SETTINGS", {
        fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "24px", color: OBSIDIAN.word,
      }).setOrigin(0.5));
    }
    this.report("pause window", "frame_rect.png", x, y, PAUSE_WIN.w, PAUSE_WIN.h);

    const CONTENT_X = x + 32;
    const CONTENT_W = PAUSE_WIN.w - 64;
    this._sliders = {};
    if (AUDIO_SETTINGS_ENABLED) {
      this.buildSliderRow(CONTENT_X, y + 66, CONTENT_W, "Music", "icon_music", "music", this.data0.music ?? 100);
      this.buildSliderRow(CONTENT_X, y + 136, CONTENT_W, "Sound", "icon_sound", "sound", this.data0.sound ?? 100);
    }

    const GAP = 16;
    const btnW = (CONTENT_W - GAP) / 2;
    const btnY = y + PAUSE_WIN.h - 62 - 30;
    const resume = this.obsidianButton(this.pauseGroup, CONTENT_X, btnY, btnW, 62);
    const resumeLbl = this.add.text(CONTENT_X + btnW / 2, btnY + 31, "RESUME", {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "18px", color: OBSIDIAN.word,
    }).setOrigin(0.5);
    this.pauseGroup.add(resumeLbl);
    resume.setInteractive({ useHandCursor: true });
    resume.on("pointerdown", () => this.closePause());
    this.report("RESUME", "frame_button.png", CONTENT_X, btnY, btnW, 62);

    const quitX = CONTENT_X + btnW + GAP;
    let quit;
    if (this.data0.kitWindows) quit = this.obsidianButton(this.pauseGroup, quitX, btnY, btnW, 62);
    else { quit = nineFrame(this, quitX, btnY, btnW, 62, "frame_button").setTint(GOLD); this.pauseGroup.add(quit); }
    const quitLabel = quitLabelOf(this.data0.quitKind);
    const quitLbl = this.add.text(quitX + btnW / 2, btnY + 31, quitLabel, {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "16px", color: this.data0.kitWindows ? OBSIDIAN.word : GOLD_HEX,
    }).setOrigin(0.5);
    this.pauseGroup.add(quitLbl);
    quit.setInteractive({ useHandCursor: true });
    quit.on("pointerdown", () => this.openQuitConfirm());
    this.report(quitLabel, "frame_button.png", quitX, btnY, btnW, 62);
  }

  /** The settings and quit windows' frame: the kit's panel in antique gold, with a second line inside it. */
  windowFrame(group, x, y, w, h) {
    if (this.data0.kitWindows) {
      // the PC windows' frame (ui/pcKit.css) in the fight's box: no frame art, square
      const g = this.add.graphics();
      g.fillGradientStyle(KIT_WIN.top, KIT_WIN.top, KIT_WIN.bottom, KIT_WIN.bottom, KIT_WIN.alpha, KIT_WIN.alpha, KIT_WIN.alpha, KIT_WIN.alpha);
      g.fillRect(x, y, w, h);
      g.lineStyle(3, KIT_WIN.line, KIT_WIN.lineA);
      g.strokeRect(x - 2, y - 2, w + 4, h + 4);
      g.lineStyle(1, OBSIDIAN.line, 0.62);
      g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      g.lineStyle(1, OBSIDIAN.line, 0.3);
      g.strokeRect(x + 6.5, y + 6.5, w - 13, h - 13);
      group.add(g);
      return;
    }
    createFramedPanel(this, group, x, y, w, h, "frame_rect", { backdrop: true }).setTint(OBSIDIAN.line);
    const inner = this.add.graphics();
    inner.lineStyle(1, OBSIDIAN.line, 0.4);
    inner.strokeRect(x + 9, y + 9, w - 18, h - 18);
    group.add(inner);
  }

  /** A primary button of those windows: the kit's frame with the obsidian filled inside its line. */
  obsidianButton(group, x, y, w, h) {
    const frame = nineFrame(this, x, y, w, h, "frame_button").setTint(GOLD);
    group.add(frame);
    const fill = this.add.graphics();
    fill.fillGradientStyle(OBSIDIAN.top, OBSIDIAN.top, OBSIDIAN.bottom, OBSIDIAN.bottom, OBSIDIAN.topA, OBSIDIAN.topA, OBSIDIAN.bottomA, OBSIDIAN.bottomA);
    if (this.data0.kitWindows) {
      // the frame stays as what takes the press; a square black button lies over all of it
      fill.fillRect(x, y, w, h);
      fill.lineStyle(1, OBSIDIAN.line, OBSIDIAN.lineA);
      fill.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    } else {
      fill.fillRect(x + 4, y + 4, w - 8, h - 8);
      fill.lineStyle(2, OBSIDIAN.line, OBSIDIAN.lineA);
      fill.strokeRoundedRect(x + 4, y + 4, w - 8, h - 8, 6);
    }
    group.add(fill);
    return frame;
  }

  closePause() {
    if (this.confirmGroup) return; // confirm is on top — RESUME/click-outside must go through RETURN first
    this.destroyPauseWindow();
    // BOD 1 fix: the blocker's own destroy is now ONLY ever reached from
    // here (a genuine close), never from handleResize()'s rebuild — see
    // buildPauseWindow()'s own comment for why.
    if (this.pauseBlocker) { this.pauseBlocker.destroy(); this.pauseBlocker = null; }
    this._pauseRect = null;
    this.paused = false;
    this.data0.onPauseChange?.(false);
  }

  /** BOD 1: split out of closePause() for the same reason buildPauseWindow()
   *  was split out of openPause() — handleResize() needs to tear down the
   *  window's stale-position visuals WITHOUT telling the caller the game has
   *  un-paused (it hasn't). BOD 1 fix: destroys ONLY the visual content
   *  (frame/sliders/buttons) — never the blocker (see buildPauseWindow()'s
   *  own comment on why destroying it here caused a real crash). */
  destroyPauseWindow() {
    if (this.pauseGroup) { this.pauseGroup.destroy(true); this.pauseGroup = null; }
  }

  /** Identical construction to SettingsScene's own audio rows (icon 22px per
   *  this spec — that scene uses 24; only the size differs) — track
   *  #142138, fill #D6B06C, knob #F5D696, dragged via a generous hit zone
   *  tracked on the scene's own pointermove/pointerup so a fast pointer
   *  leaving the small knob mid-drag still tracks. */
  buildSliderRow(x, cy, contentW, label, iconKey, settingKey, initial) {
    const iconSize = 22, iconGap = 12, labelW = 90, valueW = 40;
    if (this.textures.exists(iconKey)) {
      const icon = this.add.image(x + iconSize / 2, cy, iconKey).setOrigin(0.5);
      fitImage(icon, iconSize);
      this.pauseGroup.add(icon);
    }
    const lbl = this.add.text(x + iconSize + iconGap, cy, label, {
      fontFamily: "Manrope, sans-serif", fontStyle: "600", fontSize: "16px", color: TEXT_PRIMARY,
    }).setOrigin(0, 0.5);
    this.pauseGroup.add(lbl);

    const trackX = x + iconSize + iconGap + labelW;
    const trackW = contentW - iconSize - iconGap - labelW - valueW;
    const trackH = 8;
    const value = this.clampVolume(initial);

    const gfx = this.add.graphics();
    this.pauseGroup.add(gfx);
    const valueText = this.add.text(x + contentW, cy, `${value}`, {
      fontFamily: "Manrope, sans-serif", fontStyle: "700", fontSize: "16px", color: GOLD_HEX,
    }).setOrigin(1, 0.5);
    this.pauseGroup.add(valueText);

    const draw = (v) => {
      const ratio = Math.max(0, Math.min(1, v / 100));
      gfx.clear();
      gfx.fillStyle(0x142138, 1);
      gfx.fillRoundedRect(trackX, cy - trackH / 2, trackW, trackH, trackH / 2);
      if (ratio > 0) {
        gfx.fillStyle(OBSIDIAN.line, 1);
        gfx.fillRoundedRect(trackX, cy - trackH / 2, Math.max(trackH, trackW * ratio), trackH, trackH / 2);
      }
      const kx = trackX + trackW * ratio;
      gfx.fillStyle(0x0b1220, 1);
      gfx.fillCircle(kx, cy, 11);
      gfx.fillStyle(OBSIDIAN.knob, 1);
      gfx.fillCircle(kx, cy, 9);
      valueText.setText(`${v}`);
    };
    draw(value);

    const hitPad = 14;
    const hit = this.add.zone(trackX - hitPad, cy - 16, trackW + hitPad * 2, 32)
      .setOrigin(0, 0).setInteractive({ useHandCursor: true });
    hit.on("pointerdown", (p) => {
      this._drag = { key: settingKey, trackX, trackW };
      this.applySliderPointer(p.x);
    });
    this.pauseGroup.add(hit);
    this._sliders[settingKey] = { draw, trackX, trackW };
    this.report(`slider:${label}`, "graphics", trackX, cy - trackH / 2, trackW, trackH);
  }

  clampVolume(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.max(0, Math.min(100, Math.round(n)));
  }

  applySliderPointer(px) {
    const d = this._drag;
    if (!d) return;
    const ratio = Math.max(0, Math.min(1, (px - d.trackX) / d.trackW));
    const v = Math.round(ratio * 100);
    this._sliders[d.key]?.draw(v);
    this.data0.onSetSetting?.(d.key, v);
  }

  // -------------------------------------------------------------- C) confirm

  openQuitConfirm() {
    if (this.confirmGroup) return;
    this.data0.onConfirmChange?.(true);
    this.buildConfirmWindow();
  }

  /** BOD 1: split out of openQuitConfirm() for the same reason
   *  buildPauseWindow() was split out of openPause(). */
  buildConfirmWindow() {
    // The settings window stood half-covered behind the smaller confirm.
    this.pauseGroup?.setVisible(false);
    if (this.data0.quitKind === "forfeit") { this.buildForfeitConfirm(); return; }
    const W = this.cameras.main.width, H = this.cameras.main.height; // BOD 1: live, not the old fixed DESIGN_W/H
    const { x, y } = centered(W, H, CONFIRM_WIN.w, CONFIRM_WIN.h);
    this.confirmGroup = this.add.container(0, 0);
    this.confirmGroup.setDepth(1100);
    // BOD 1 fix: same as buildPauseWindow() — create once, never destroy
    // inside handleResize()'s rebuild (see that method's own comment for the
    // exact crash this avoids).
    if (!this.confirmBlocker) this.confirmBlocker = addOverlayBlocker(this, 1099);
    // deliberately no click-outside-closes here — an accidental miss-click
    // must never silently discard the confirmation; only RETURN backs out.

    this.windowFrame(this.confirmGroup, x, y, CONFIRM_WIN.w, CONFIRM_WIN.h);
    this.report("quit-confirm window", "frame_rect.png", x, y, CONFIRM_WIN.w, CONFIRM_WIN.h);

    const CONTENT_X = x + 30;
    const CONTENT_W = CONFIRM_WIN.w - 60;
    const msg = this.add.text(x + CONFIRM_WIN.w / 2, y + 70, "You will lose all progress.", {
      fontFamily: "Manrope, sans-serif", fontStyle: "600", fontSize: "19px", color: TEXT_PRIMARY,
      align: "center",
    }).setOrigin(0.5);
    this.confirmGroup.add(msg);
    this.report("warning text", "text", msg.x - msg.width / 2, msg.y - msg.height / 2, msg.width, msg.height);

    const GAP = 16;
    const btnW = (CONTENT_W - GAP) / 2;
    const btnY = y + CONFIRM_WIN.h - 58 - 28;

    // 2026-09-01 — CONFIRM moved to the LEFT slot, RETURN to the RIGHT slot
    // (was the other way around), per the developer's explicit ask. Each
    // button's own look/behavior (tint, label color, click handler) stayed
    // attached to its OWN semantic role — only the two X positions swapped.
    const leftX = CONTENT_X;
    const rightX = CONTENT_X + btnW + GAP;

    const conf = this.obsidianButton(this.confirmGroup, leftX, btnY, btnW, 58);
    const confLbl = this.add.text(leftX + btnW / 2, btnY + 29, "CONFIRM", {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "17px", color: OBSIDIAN.word,
    }).setOrigin(0.5);
    this.confirmGroup.add(confLbl);
    conf.setInteractive({ useHandCursor: true });
    conf.on("pointerdown", () => this.data0.onQuit?.());
    this.report("CONFIRM", "frame_button.png", leftX, btnY, btnW, 58);

    const ret = nineFrame(this, rightX, btnY, btnW, 58, "frame_button").setTint(GOLD);
    this.confirmGroup.add(ret);
    const retLbl = this.add.text(rightX + btnW / 2, btnY + 29, "RETURN", {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "17px", color: GOLD_HEX,
    }).setOrigin(0.5);
    this.confirmGroup.add(retLbl);
    ret.setInteractive({ useHandCursor: true });
    ret.on("pointerdown", () => this.closeQuitConfirm());
    this.report("RETURN", "frame_button.png", rightX, btnY, btnW, 58);
  }

  /** The Arena's confirm (FORFEIT_WIN): "Forfeit?", YES / NO and nothing to
   *  explain - the match is lost either way the player leaves it. YES closes
   *  both windows before it reports, so the HUD never stands paused over the
   *  result. Same blocker and no click-outside as the dungeon's. */
  buildForfeitConfirm() {
    const W = this.cameras.main.width, H = this.cameras.main.height;
    const { w, h, titleY, btn } = FORFEIT_WIN;
    const { x, y } = centered(W, H, w, h);
    this.confirmGroup = this.add.container(0, 0);
    this.confirmGroup.setDepth(1100);
    if (!this.confirmBlocker) this.confirmBlocker = addOverlayBlocker(this, 1099);

    this.windowFrame(this.confirmGroup, x, y, w, h);
    this.report("forfeit-confirm window", "frame_rect.png", x, y, w, h);

    const title = this.add.text(x + w / 2, y + titleY, "Forfeit?", {
      fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "32px", color: GOLD_HEX,
    }).setOrigin(0.5);
    this.confirmGroup.add(title);

    // AFFIRMATIVE LEFT, CANCEL RIGHT, both lit - as Confirm.svelte draws them.
    const btnY = y + h - btn.bottom;
    const button = (bx, label, onPress) => {
      const frame = this.obsidianButton(this.confirmGroup, bx, btnY, btn.w, btn.h);
      this.confirmGroup.add(this.add.text(bx + btn.w / 2, btnY + btn.h / 2, label, {
        fontFamily: "Cinzel, Georgia, serif", fontStyle: "700", fontSize: "20px", color: OBSIDIAN.word,
      }).setOrigin(0.5));
      frame.setInteractive({ useHandCursor: true });
      frame.on("pointerdown", onPress);
      this.report(label, "frame_button.png", bx, btnY, btn.w, btn.h);
    };
    button(x + btn.pad, "YES", () => {
      this.closeQuitConfirm();
      this.closePause();
      this.data0.onQuit?.();
    });
    button(x + w - btn.pad - btn.w, "NO", () => this.closeQuitConfirm());
  }

  closeQuitConfirm() {
    this.destroyConfirmWindow();
    this.pauseGroup?.setVisible(true);
    // BOD 1 fix: the blocker's own destroy is now ONLY ever reached from
    // here, never from handleResize()'s rebuild — see buildConfirmWindow()'s
    // own comment.
    if (this.confirmBlocker) { this.confirmBlocker.destroy(); this.confirmBlocker = null; }
    this.data0.onConfirmChange?.(false);
  }

  /** BOD 1: split out of closeQuitConfirm() for the same reason
   *  destroyPauseWindow() was split out of closePause(). BOD 1 fix: destroys
   *  ONLY the visual content — never the blocker (see buildConfirmWindow()'s
   *  own comment). */
  destroyConfirmWindow() {
    if (this.confirmGroup) { this.confirmGroup.destroy(true); this.confirmGroup = null; }
  }

  // ----------------------------------------------------------------- public

  /** Esc: one step back out of the windows - the confirm first (RETURN, or NO in the Arena), then the
   *  settings window (RESUME). With neither up it does nothing: opening the window is the gear's.
   *  Returns what it closed. */
  escape() {
    if (this.confirmGroup) { this.closeQuitConfirm(); return "confirm"; }
    if (this.pauseGroup) { this.closePause(); return "pause"; }
    return null;
  }

  /** The ONE place a HUD button's actual behaviour lives — called both by
   *  this scene's own native Phaser pointerdown handlers (used while a
   *  window is open and the whole canvas is capturing input) AND directly
   *  by the Svelte wrapper's small DOM hit-zones (used the rest of the
   *  time — see CombatHudScene.svelte's own header comment on why a plain
   *  full-canvas click listener can't be used here). Never call the two
   *  paths differently, or the corners would behave inconsistently
   *  depending on whether a window happens to be open. */
  clickHotzone(id) {
    if (id === "gear") {
      // Always opens the internal Pause window (Music/Sound sliders +
      // RESUME/QUIT DUNGEON, or FORFEIT in the Arena) — Battle.svelte used to redirect this to the
      // external SettingsScene (onGearClick, reverted); every caller now
      // gets this same window, matching Sprite Lab's own default.
      this.openPause();
      return;
    }
    // Always call through — never gate on autoUnlocked here. The locked
    // *look* (dimmed frame + padlock) is refreshAuto()'s own job, driven
    // directly by the autoUnlocked prop; whether a locked CLICK does
    // something (Battle.svelte's tapAuto() flashes a "locked" tip) or
    // nothing (Sprite Lab passes a plain no-op) is the caller's call, not
    // this scene's. Gating it here silently swallowed Battle.svelte's own
    // lock-flash feedback — found live, since Sprite Lab's no-op made the
    // bug invisible there (calling vs. not calling an empty function looks
    // identical either way).
    if (id === "auto") { this.data0.onToggleAuto?.(); return; }
    if (id === "instakill") { this.data0.onInstakill?.(); return; }
    if (id === "sethp1") { this.data0.onSetOneHp?.(); return; }
    if (id === "forcecrit") { this.data0.onForceCrit?.(); return; }
    if (id === "lose") { this.data0.onInstalose?.(); return; }
    // Same rule as "auto" above, made explicit here too (2026-08-28,
    // character-onboarding revision / old-panel retirement — found while
    // writing CombatHudScene.test.ts, which proves it directly): called
    // through UNCONDITIONALLY, regardless of that slot's own ready/cooldown/
    // locked state. refreshSkills()'s own tint/dark-overlay/padlock is a
    // pure VISUAL — this scene never checks skills[i].state before firing.
    // Filtering an invalid click (on cooldown, or a locked slot with no
    // skill in it at all) is entirely the CALLER's job, not this scene's —
    // Battle.svelte's own hudSkillClick() -> pickSkill() do exactly that
    // filtering today. A future caller that doesn't reproduce those same
    // guards would have NO protection at all against submitting a
    // cooldown/locked skill.
    const sm = /^skill(\d)$/.exec(id);
    if (sm) { this.data0.onSkillClick?.(Number(sm[1])); return; }
    const m = /^speed(\d)$/.exec(id);
    if (m) this.data0.onSpeed?.(Number(m[1]));
  }

  /** Live update from the caller — never rebuilds the whole scene, just the
   *  fields that changed (matching EquipmentScene's own refreshData
   *  convention). */
  refreshData(data) {
    Object.assign(this.data0, data);
    if (data.elapsedSec !== undefined) this.timeText?.setText(fmtTime(data.elapsedSec));
    if (data.mapCurrent !== undefined || data.mapTotal !== undefined || data.mapLabel !== undefined) {
      const label = mapTextOf(this.data0);
      // Only ever RETEXTS an existing plate. A fight that started with no map
      // (label null at boot) never gains one mid-fight — the coordinate is a
      // property of which fight this is, and that cannot change while it runs.
      if (label !== null) this.mapText?.setText(label);
    }
    if (data.speed !== undefined) this.refreshSpeed(data.speed);
    if (data.autoUnlocked !== undefined || data.autoActive !== undefined) {
      this.refreshAuto(this.data0.autoUnlocked, this.data0.autoActive);
    }
    if (data.skills !== undefined) this.refreshSkills(data.skills);
    if (data.showSkills !== undefined) this.skillGroup.setVisible(data.showSkills);
    if (data.music !== undefined) this._sliders?.music?.draw(this.clampVolume(data.music));
    if (data.sound !== undefined) this._sliders?.sound?.draw(this.clampVolume(data.sound));
  }
}
