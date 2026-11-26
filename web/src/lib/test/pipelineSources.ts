/**
 * Which of the asset pipeline's SOURCE files are present in this checkout.
 *
 * The public showcase repository ships only what the running game loads: the
 * packed sprite sheets as lossless WebP (not their PNG twins, which are the
 * pipeline's own source and fallback), no dev-only 3D models or Sprite Lab
 * exports, and no recorded audio (every cue falls back to a generated tone).
 * Tests that check the pipeline's output against those sources skip when the
 * sources are absent, and run in full in a checkout that has them.
 */
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PUBLIC = resolve(dirname(fileURLToPath(import.meta.url)), "../../../public");

/** The packed sheets' PNG twins (the WebP copies are always shipped). */
export const HAS_PACKED_PNG = existsSync(resolve(PUBLIC, "sprites/packed/memfis_back_dead.png"));

/** The recorded music and sound effects under public/audio. */
export const HAS_AUDIO = existsSync(resolve(PUBLIC, "audio/sfx_buy.ogg"));

/** The dev-only 3D models (heroes3d/, enemies3d/) and Sprite Lab exports (sprites2d/). */
export const HAS_DEV_MODELS = existsSync(resolve(PUBLIC, "heroes3d")) && existsSync(resolve(PUBLIC, "sprites2d"));
