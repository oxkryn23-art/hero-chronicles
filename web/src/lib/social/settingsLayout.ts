/**
 * The SETTINGS window's metrics, carried over from SettingsScene.js.
 *
 * MONOLITHIC by explicit spec: ONE panel, no nested framed sub-panels.
 * Sections are separated only by a heading and a 1px line running the FULL
 * content width — never a short stub in the middle.
 *
 * The window's size follows its content. The Phaser version had to lay every
 * row out in a container, measure the total and only then build the window
 * around it, because a hand-kept table of y positions drifted twice — SIGN OUT
 * ran over the Support ID row, and the Music row over the AUDIO heading. Here
 * the rows are flow layout and the browser does that measuring.
 */
export const PAD = { side: 36, bottom: 36, bottomPc: 24 };
/** The PC layout's small centred window: its content's width (the window is this plus PAD.side twice). */
export const PC_CONTENT_W = 1100;

export const GAP = {
  heading: 10, // a section heading -> its first row
  line: 18,    // between the rows of one section
  row: 10,     // between the two slider rows
  section: 24, // above and below a section divider, and under the title
};

export const BTN = { h: 46, padX: 24, gap: 12 };
export const COPY = { w: 74, h: 26, gap: 10 };
/** On the PC layout, at the text floor: `wide` holds "PRESS CTRL+C". */
export const COPY_PC = { w: 96, wide: 180, h: 36 };

/** labelW is the icon + gap + label band before the slider track starts. */
export const AUDIO = { rowH: 40, labelW: 190, valueW: 70, minTrackW: 320, iconSize: 24, iconGap: 10 };

export const HEADING = { size: 14, color: "#8c9cb6", letterSpacing: 2.5 };
export const DIVIDER_COLOR = "#1a2a44";
/**
 * The slider. `hitH` and `hitPad` are the band a pointer may grab it by — the
 * bar itself is 8px tall and the knob sits centred on each end, so a hit area
 * the size of the bar would leave half the knob unreachable at 0 and at 100.
 */
export const TRACK = { h: 8, hitH: 32, hitPad: 14, knobOuter: 11, knobInner: 9 };
export const TRACK_COLOR = "#142138";
export const FILL_COLOR = "#d6b06c";
export const KNOB_COLOR = "#f5d696";
export const KNOB_OUTLINE = "#0b1220";

export const SIGN_OUT_LABEL = "SIGN OUT";

/**
 * What the ACCOUNT section says: every player is a guest of this browser, and signing out leaves the account for
 * good (there is no other way back into it). The sign-out asks before it does it (Settings.svelte).
 */
export const DESCRIPTION = {
  guest: "You play as a guest: this browser keeps you signed in to your account.",
};
export const SIGN_OUT_CONFIRM = {
  title: "SIGN OUT",
  body: "A guest account cannot be opened again once you sign out: its heroes, gear and progress stay behind.",
  yes: "SIGN OUT",
  no: "CANCEL",
};

/**
 * The account-deletion confirmation. A TEXT LINK opens it, not a frame
 * button: a row of identical frames invites hitting the wrong one, and this is
 * the one action here that cannot be taken back. The real guard is the window,
 * which asks for a phrase the SERVER supplies, so the client never decides
 * what counts as confirmation.
 */
export const DELETE_WIN = { w: 560, h: 320, fieldW: 320, fieldH: 44, btnW: 200, btnH: 52 };
/** The same on the PC layout, where its text keeps the 16 px floor and an error needs its line over the buttons. */
export const DELETE_WIN_PC = { w: 560, h: 344, fieldW: 480, fieldH: 44, btnW: 220, btnH: 52 };

/**
 * Every account button is as wide as the WIDEST label it can ever show, plus padding, so a label that changes
 * mid-session never resizes the window.
 */
export function accountButtonWidth(
  measure: (text: string) => number,
  labels: readonly string[],
): number {
  return Math.ceil(Math.max(...labels.map(measure))) + BTN.padX * 2;
}

/** 0-100, and never NaN — a missing setting reads as silence, not as a crash. */
export function clampVolume(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Where a pointer at `px` lands on a track starting at `trackX`, as 0-100. */
export function volumeFromPointer(px: number, trackX: number, trackW: number): number {
  if (trackW <= 0) return 0;
  return Math.round(Math.max(0, Math.min(1, (px - trackX) / trackW)) * 100);
}
