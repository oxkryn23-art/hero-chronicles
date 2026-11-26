/**
 * worldRegions.js — plain data mirroring Start.js's own REGIONS array
 * (id/name/cx/cy), duplicated ON PURPOSE rather than imported from Start.js:
 * Start.js does `class Start extends Phaser.Scene` at module scope, so
 * importing it anywhere outside the one already-guarded boot path in
 * WorldMapScene.svelte (WebGL probe -> import("phaser") -> set
 * globalThis.Phaser -> THEN import("./Start.js")) throws
 * "Phaser is not defined" — including from a component test or the
 * no-WebGL fallback UI, both of which need this data with no Phaser
 * involved at all. This file has zero Phaser dependency, so it's safe to
 * import anywhere.
 *
 * MUST be kept in sync BY HAND with Start.js's own REGIONS array if that
 * ever changes (ids or cx/cy) — Start.js itself stays untouched per the
 * developer's own instruction, so this can't be derived from it. `name` here
 * mirrors Start.js's PLAQUE_TEXT/PLACEHOLDER_TEXT table (the DISPLAYED
 * name), not its (unused) REGIONS[].name field — keep it in sync with that
 * table instead if a region gets renamed.
 */
export const REGIONS = [
    { id: 'nelychbo',   name: 'NELYCHBO',     cx: 0.4929, cy: 0.8160 },
    { id: 'windhaven',  name: 'coming soon',  cx: 0.1886, cy: 0.7955 },
    { id: 'sunderash',  name: 'coming soon',  cx: 0.1872, cy: 0.4655 },
    { id: 'frosthold',  name: 'coming soon',  cx: 0.1816, cy: 0.1619 },
    { id: 'dragonscar', name: 'coming soon',  cx: 0.4713, cy: 0.1625 },
    { id: 'verdanthia', name: 'coming soon',  cx: 0.7159, cy: 0.1921 },
    { id: 'mirehollow', name: 'coming soon',  cx: 0.7909, cy: 0.4962 },
    { id: 'hellvorge',  name: 'FENRIRS',      cx: 0.8238, cy: 0.8125 },
    { id: 'aurelium',   name: 'coming soon',  cx: 0.9073, cy: 0.2616 },
    { id: 'arena',      name: 'ARENA',        cx: 0.5081, cy: 0.4601 },
];

/**
 * Each region's baked name plaque, mirrored from Start.js's PLAQUE_POS (same
 * hand-kept rule as REGIONS above; worldRegions.test.ts reads Start.js's
 * table and fails on any difference): cx/cy/w/h are fractions of the whole
 * map, fontPx the label's size in the map's native 6656x3712 pixels.
 *
 * The static map uses it so its labels sit ON the plaques, the size and ink
 * the scene draws them at. Until 2026-10-10 it put a small dark box at each
 * island's centre instead, and left every plaque blank cream - which the
 * developer saw whenever the scene missed its boot deadline (that fallback has
 * stood in for a slow boot since 137feba, 2026-10-04, not only for no WebGL).
 */
export const MAP_NATIVE_H = 3712;
/** Lit under the pointer with no hover card (Start.js setHover; the developer, 2026-10-31: as the Arena). */
export const HOVER_LIT = ["nelychbo"];
export const PLAQUES = {
    frosthold:  { cx: 0.2052, cy: 0.2480, w: 0.0614, h: 0.0207, fontPx: 50 },
    dragonscar: { cx: 0.4749, cy: 0.2407, w: 0.0699, h: 0.0210, fontPx: 59 },
    verdanthia: { cx: 0.7123, cy: 0.2452, w: 0.0663, h: 0.0275, fontPx: 57 },
    aurelium:   { cx: 0.9117, cy: 0.3362, w: 0.0583, h: 0.0213, fontPx: 50 },
    sunderash:  { cx: 0.2046, cy: 0.5385, w: 0.0634, h: 0.0251, fontPx: 52 },
    arena:      { cx: 0.5080, cy: 0.5543, w: 0.0561, h: 0.0399, fontPx: 100 },
    mirehollow: { cx: 0.7580, cy: 0.5570, w: 0.0441, h: 0.0242, fontPx: 58 },
    windhaven:  { cx: 0.2104, cy: 0.8613, w: 0.0591, h: 0.0210, fontPx: 54 },
    nelychbo:   { cx: 0.4595, cy: 0.8879, w: 0.0655, h: 0.0191, fontPx: 70 },
    hellvorge:  { cx: 0.8051, cy: 0.8754, w: 0.0594, h: 0.0259, fontPx: 76 },
};
