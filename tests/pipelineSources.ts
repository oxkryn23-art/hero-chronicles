/**
 * Which of the asset pipeline's SOURCE files are present in this checkout.
 *
 * The public showcase repository ships only what the running game loads: the
 * packed sprite sheets as lossless WebP (not their PNG twins), no recorded
 * audio, and none of the tool-side source images (mask edits, render
 * sources). Tool tests that need those sources skip when they are absent and
 * run in full in a checkout that has them.
 */
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const REPO = resolve(__dirname, "..");

/** The packed sheets' PNG twins (the WebP copies are always shipped). */
export const HAS_PACKED_PNG = existsSync(resolve(REPO, "web/public/sprites/packed/memfis_back_dead.png"));

/** The recorded music and sound effects under web/public/audio. */
export const HAS_AUDIO = existsSync(resolve(REPO, "web/public/audio/sfx_buy.ogg"));

/** The hand-edited mask overlays and their renders under tools/blender/mask_edits. */
export const HAS_MASK_EDITS = (() => {
  const dir = resolve(REPO, "tools/blender/mask_edits");
  if (!existsSync(dir)) return false;
  const walk = (d: string): boolean =>
    readdirSync(d, { withFileTypes: true }).some((e) => (e.isDirectory() ? walk(resolve(d, e.name)) : /\.png$/i.test(e.name)));
  return walk(dir);
})();
