/**
 * WHERE THE ARROW SITS ON THE DRAWN BOW (the developer, round 3: "the charge
 * at the bow, where the arrow and the drawn string are - measure it on the
 * animation's frames, both views, do not guess").
 *
 * Measured by hand on the packed sheets, at full draw, against a 20 px grid:
 * the middle of the arrow, between the bow hand and the string hand, in the frame's own packed px. Turned into a point
 * relative to the fighter - across from its standing column and up from its
 * feet, both as fractions of its body height - against each sheet's own
 * standing column (`_meta_<char>.originX`), feet (`feetRatio`) and body
 * height (`charHeightPx`) in the manifest, so it follows the fighter's size
 * and is mirrored with the sheet. Flena's aiming angles (spell2m45 ...
 * spell2p45) are her base angle's.
 */
import manifest from "../../../public/sprites/packed/manifest.json";

interface Measure { sheet: string; frame: number; x: number; y: number }
const MEASURED: Readonly<Record<string, Readonly<Record<string, Measure>>>> = {
  // Charged Arrow (spell2): full draw at f45 of 60; she lets go at 0.85 (releaseFrac.ts)
  flena: {
    ne: { sheet: "flena_ne_spell2", frame: 45, x: 216, y: 89 },  // string hand 198,88 - bow hand 232,89
    nw: { sheet: "flena_nw_spell2", frame: 45, x: 168, y: 88 },  // bow 140,88 (behind her head) - string hand 195,88
    se: { sheet: "flena_se_spell2", frame: 45, x: 115, y: 117 }, // bow hand 86,118 - string hand at the chin 144,115
    sw: { sheet: "flena_sw_spell2", frame: 45, x: 129, y: 99 },  // bow hand 158,116 - string hand 100,82
  },
  // Piercing Shot (spell3): full draw from about f30 to f45 of 60. Longshot (spell1) is drawn the same way
  // (2026-10-11: the string hand at f45 of spell1 within 2 px of f40 of spell3 in both views)
  longbo: {
    back: { sheet: "longbo_back_spell3", frame: 40, x: 192, y: 135 },  // string hand 180,135 - bow hand 204,136
    front: { sheet: "longbo_front_spell3", frame: 40, x: 157, y: 150 }, // bow hand 150,170 - string at the face 164,138
  },
};

/**
 * WHERE EVERY OTHER SHOT LEAVES (2026-10-11, the developer: "every projectile and wave starts from the right
 * point of the take - Hanca's barrel as she thrusts it forward, the tip of Grayet's staff"), by `<art>:<take>`
 * and view, measured on the packed sheets at the frame the shot leaves (hitTiming.ts IMPACT_FRAMES) - the
 * silhouette's extreme pixel in the reaching direction, each looked at:
 *
 *   longbo spell2  the arrow loosed straight up: the nock at his ear, the bow upright (f18, drawn f11-f19)
 *   hanca          the barrel's mouth at f28, aimed, the frame before the recoil kicks it up (f29)
 *   grayet         the staff's far end at f22, thrust out at its longest (spell2 is the same take)
 *   ryass spell1   his hand flung out at f26; spell2 his hands held out, poured from (f16-f46)
 *   lena spell1    her free hand thrust out at f30, the book in the other
 *   memfis spell2  the air wave out of his cut: the blade raised as the cut begins (f33), the middle of its green
 */
const MEASURED_BY_TAKE: Readonly<Record<string, Readonly<Record<string, Measure>>>> = {
  "longbo:spell2": {
    back: { sheet: "longbo_back_spell2", frame: 18, x: 188, y: 140 },
    front: { sheet: "longbo_front_spell2", frame: 18, x: 160, y: 112 },
  },
  "hanca:spell1": {
    back: { sheet: "hanca_back_spell1", frame: 28, x: 204, y: 24 },
    front: { sheet: "hanca_front_spell1", frame: 28, x: 144, y: 71 },
  },
  "hanca:spell3": {
    back: { sheet: "hanca_back_spell3", frame: 28, x: 204, y: 24 },
    front: { sheet: "hanca_front_spell3", frame: 28, x: 144, y: 71 },
  },
  "grayet:spell1": {
    back: { sheet: "grayet_back_spell1", frame: 22, x: 167, y: 156 },
    front: { sheet: "grayet_front_spell1", frame: 22, x: 376, y: 122 },
  },
  "grayet:spell2": {
    back: { sheet: "grayet_back_spell2", frame: 22, x: 167, y: 156 },
    front: { sheet: "grayet_front_spell2", frame: 22, x: 376, y: 122 },
  },
  "ryass:spell1": {
    back: { sheet: "ryass_back_spell1", frame: 26, x: 224, y: 129 },
    front: { sheet: "ryass_front_spell1", frame: 26, x: 55, y: 149 },
  },
  "ryass:spell2": {
    back: { sheet: "ryass_back_spell2", frame: 28, x: 198, y: 106 },
    front: { sheet: "ryass_front_spell2", frame: 28, x: 81, y: 160 },
  },
  // Memfis 2's air wave leaves his cut (2026-10-11): the blade at f33, raised over his head as the cut begins (it is
  // swept down in front of him by f34, hidden behind his body from behind) - the middle of its green, both views
  "memfis:spell2": {
    back: { sheet: "memfis_back_spell2", frame: 33, x: 269, y: 137 },
    front: { sheet: "memfis_front_spell2", frame: 33, x: 156, y: 152 },
  },
  "lena:spell1": {
    back: { sheet: "lena_back_spell1", frame: 30, x: 252, y: 144 },
    front: { sheet: "lena_front_spell1", frame: 30, x: 101, y: 190 },
  },
};

type Sheet = { frameWidth: number; frameHeight: number; feetRatio: number; charHeightPx: number };
const M = manifest as unknown as Record<string, Sheet & { originX?: Record<string, number> }>;

const toPoint = (art: string, view: string, m: Measure | undefined): { dx: number; up: number } | null => {
  if (!m) return null;
  const sheet = M[m.sheet], originX = M[`_meta_${art}`]?.originX?.[view];
  if (!sheet || originX == null) return null;
  return {
    dx: (m.x - originX * sheet.frameWidth) / sheet.charHeightPx,
    up: (sheet.feetRatio * sheet.frameHeight - m.y) / sheet.charHeightPx,
  };
};

/** The arrow on the drawn bow of `art` in `view`: `dx` across from its standing column, `up` from its feet, in body heights. */
export function bowDrawAt(art: string, view: string | null | undefined): { dx: number; up: number } | null {
  return view ? toPoint(art, view, MEASURED[art]?.[view]) : null;
}

/**
 * Where a shot of `art` playing `anim` in `view` leaves it - the take's own measurement, else the drawn bow -
 * in the same terms as bowDrawAt; null for a take nobody measured.
 */
export function launchAt(art: string, view: string | null | undefined, anim?: string | null): { dx: number; up: number } | null {
  if (!view) return null;
  const own = anim ? MEASURED_BY_TAKE[`${art}:${anim}`]?.[view] : undefined;
  return own ? toPoint(art, view, own) : bowDrawAt(art, view);
}

/** Every measured art and view, for the tests. */
export const BOW_DRAW_MEASURED = MEASURED;
/** Every measured take, for the tests. */
export const LAUNCH_MEASURED = MEASURED_BY_TAKE;
