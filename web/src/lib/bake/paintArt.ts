/**
 * THE PAINTER, FOR THE BAKE ONLY.
 *
 * Every hero's head avatar, full body and summon-platform picture is a FILE
 * since 2026-10-02 (web/public/heroes/baked/, tools/bake_variants). This is
 * what paints those files, in a browser, once per change - and nothing in the
 * game imports it. The game reads the files (bakedArt.ts).
 *
 * MOVED, NOT REWRITTEN. `paintAvatar` is ui/heroAvatar.ts's `paintOne` and
 * the body and platform functions are summon/platformArt.ts's, as they were
 * when the game painted at run time; the bake was checked pixel for pixel
 * against what the game painted that day. The recolour itself is still
 * heroAvatarAura.ts + combat/rampCanvas.ts + RAMP_GLSL, unchanged.
 *
 * ONE DIFFERENCE, ON PURPOSE: a failure is an ERROR here. The run-time code
 * fell back to the base's own picture when a recolour could not be drawn -
 * a variant shown in its base's colours, silently. A bake that cannot draw
 * a variant must stop, so nothing below returns the plain art for a hero
 * that has a recolour.
 */
import { loadImage } from "../assetPreload";
import { paintHeroAvatar } from "../heroAvatarAura";
import { paintMonsterAvatar, type MonsterBackdropName } from "../monsterAvatarAura";
import { frameSrc } from "../ui/tint";
import { INSET } from "../ui/nineSlice";
import { DIM_TINT } from "../ui/heroAvatar";
import { characterOf, frontOf, frontMaskOf, FRONT_FIGURE, PLATFORM_BODY_PX } from "../heroArt";
import { ELEMENT_GLOW, PLATFORM_BODY_GLOW_PX, PLATFORM_BODY_GLOW_PASSES } from "../elementGlow";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { rampFor, type RampData } from "../combat/elementRamp";
import { rampImageToCanvas, AVATAR_LOOK_OFF, type AvatarLook } from "../combat/rampCanvas";
import { avatarLookFor } from "../heroAvatarLook";

/** The same supersampling the Phaser side paints at. */
export const PAINT_SCALE = 2;

/** One avatar file: whose, how big, framed or a plain square, dimmed or not. */
export interface PaintSpec {
  /** The head art's url (heroArt.ts's avatarOf). */
  avatarUrl: string;
  /** Its recolour mask (heroArt.ts's avatarMaskOf). */
  avatarMaskUrl?: string | null;
  /** What the aura's pattern is seeded from — the hero's own id. */
  seedId: string;
  element: string | null;
  size: number;
  framed?: boolean;
  /** Painted with NO aura and multiplied by DIM_TINT (HeroTile's `dim`). */
  dim?: boolean;
}

/**
 * Multiply every pixel's colour by `tint`, alpha untouched - what Phaser's
 * setTint does to a dimmed portrait on the canvas side.
 */
export function dimPixels(px: Uint8ClampedArray, tint: number): void {
  const r = (tint >> 16) & 255, g = (tint >> 8) & 255, b = tint & 255;
  for (let i = 0; i < px.length; i += 4) {
    px[i] = Math.round((px[i]! * r) / 255);
    px[i + 1] = Math.round((px[i + 1]! * g) / 255);
    px[i + 2] = Math.round((px[i + 2]! * b) / 255);
  }
}

/** How long one image may take before the bake gives up on it. */
const IMAGE_CAP_MS = 30000;

/**
 * Whether `img` holds real pixels, waiting for it if it is still loading.
 * loadImage hands an image back after 2 s whether it has loaded or not; a
 * painter must wait for the real thing or it paints nothing.
 */
export function imageReady(img: HTMLImageElement, capMs = IMAGE_CAP_MS): Promise<boolean> {
  if (img.complete) return Promise.resolve(img.naturalWidth > 0);
  return new Promise((resolve) => {
    const done = (ok: boolean) => { clearTimeout(t); resolve(ok); };
    const t = setTimeout(() => done(false), capMs);
    img.addEventListener("load", () => done(img.naturalWidth > 0), { once: true });
    img.addEventListener("error", () => done(false), { once: true });
  });
}

async function ready(url: string): Promise<HTMLImageElement> {
  const img = await loadImage(url);
  if (!(await imageReady(img))) throw new Error(`bake: ${url} did not load`);
  return img;
}

let slotImage: HTMLImageElement | null = null;

/** One avatar, as the game drew it: aura, band, lightning, head, frame cut, dim. */
export async function paintAvatar(spec: PaintSpec): Promise<HTMLCanvasElement> {
  if (spec.framed && !slotImage) slotImage = await ready(frameSrc("frame_slot"));
  const head = await ready(spec.avatarUrl);
  const mask = spec.avatarMaskUrl ? await ready(spec.avatarMaskUrl) : undefined;
  const canvas = paintHeroAvatar({
    element: (spec.dim ? null : spec.element ?? null) as never,
    seedId: spec.seedId,
    size: spec.size,
    scale: PAINT_SCALE,
    head,
    mask,
    frame: spec.framed ? slotImage ?? undefined : undefined,
    inset: INSET,
  });
  if (spec.dim) {
    const ctx = canvas.getContext("2d")!;
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    dimPixels(img.data, DIM_TINT);
    ctx.putImageData(img, 0, 0);
  }
  return canvas;
}

/**
 * One monster avatar (2026-10-03): its background, the head in its battle
 * colour (monsterAvatarAura.ts). `headUrl` and `maskUrl` are monsterArt.ts's
 * monsterHeadOf and monsterMaskOf, `backdrop` its monsterBackdropOf.
 */
export async function paintMonster(
  headUrl: string, maskUrl: string | null, backdrop: MonsterBackdropName, monsterId: string, size: number,
): Promise<HTMLCanvasElement> {
  const [head, mask] = await Promise.all([ready(headUrl), maskUrl ? ready(maskUrl) : Promise.resolve(undefined)]);
  return paintMonsterAvatar({ seedId: monsterId, size, scale: PAINT_SCALE, head, mask, backdrop });
}

// --- the full body and the summon platform ---------------------------------
//
// A variant's body is its base's front recoloured through the SAME ROW ITS
// AVATAR USES - its row in src/game/variants.ts, with AVATAR_ROW laid over it
// where the avatar has one (hanca, mohan, ryass), because the body stands next
// to the avatar and the two must read as one hero. What belongs to a face
// alone - the irises, the hair-tip fix - is left out. ryass's ombre is kept,
// run down the HAIR's own length on the body (bodyOmbre below).
//
// THE PLATFORM'S picture also carries the glow Heroes draws round the body
// (platformGlow below): Heroes does it in CSS, a Phaser image cannot, so it is
// baked in - the same colour, at the platform's own strength.

/** What to recolour for this hero's body, or null when it keeps its own front. */
export function bodyRecolour(heroId: string): { art: string; mask: string; ramp: RampData } | null {
  const art = frontOf(heroId);
  const mask = frontMaskOf(heroId);
  const ramp = rampFor(heroId, avatarLookFor(heroId).row ?? undefined);
  return art && mask && ramp ? { art, mask, ramp } : null;
}

/** The plain art: the front render when one exists, else the old full-body PNG. */
export const plainBodyArt = (heroId: string): string | null => frontOf(heroId) ?? characterOf(heroId);

/**
 * The body for this hero: a data url when it is recoloured, the plain front's
 * url when it keeps its own (a base). Throws when a recolour cannot be drawn.
 */
export async function paintBody(heroId: string): Promise<string> {
  const plain = plainBodyArt(heroId);
  const r = bodyRecolour(heroId);
  if (!r) {
    if (!plain) throw new Error(`bake: ${heroId} has no body art`);
    return plain;
  }
  const [art, mask] = await Promise.all([ready(r.art), ready(r.mask)]);
  const url = paint(heroId, art, mask, r.ramp);
  if (!url) throw new Error(`bake: the recolour of ${heroId}'s body could not be drawn (WebGL?)`);
  return url;
}

/**
 * The glow round this hero's body on the platform, in the FRONT's own pixels:
 * the element's colour Heroes uses, and PLATFORM_BODY_GLOW_PX of blur as it
 * will stand on the platform - the front is drawn there with its body
 * PLATFORM_BODY_PX tall, so the blur is scaled up by the same factor before
 * it is baked. A canvas shadowBlur and a CSS drop-shadow blur are the same
 * Gaussian (sigma = half the number). Null for a hero with no element glow.
 */
export function platformGlow(heroId: string): { color: string; blur: number; passes: number } | null {
  const element = (DEFAULT_CONFIG.heroes as Record<string, { element?: string }>)[heroId]?.element;
  const color = element ? (ELEMENT_GLOW as Record<string, string>)[element] : undefined;
  if (!color) return null;
  const body = (FRONT_FIGURE.feet - FRONT_FIGURE.head) * FRONT_FIGURE.height;
  return { color, blur: (PLATFORM_BODY_GLOW_PX * body) / PLATFORM_BODY_PX, passes: PLATFORM_BODY_GLOW_PASSES };
}

/** The platform's picture: `body` (paintBody's url) with its glow baked in. */
export async function paintPlatform(heroId: string, body: string): Promise<string> {
  const glow = platformGlow(heroId);
  if (!glow || !frontOf(heroId)) return body;
  const img = await ready(body);
  const c = document.createElement("canvas");
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext("2d")!;
  // The shadow alone, `passes` times - the picture is drawn off the canvas
  // and its shadow offset back onto it - then the picture once on top, so
  // a denser glow does not also draw the figure's soft edges twice.
  ctx.shadowColor = glow.color;
  ctx.shadowBlur = glow.blur;
  ctx.shadowOffsetX = c.width;
  for (let i = 0; i < glow.passes; i++) ctx.drawImage(img, -c.width, 0);
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.drawImage(img, 0, 0);
  return c.toDataURL("image/png");
}

/** The mask's green channel as a step, as the shader reads it. */
const stepOf = (g: number) => (g / 255 > 0.05 ? Math.floor((g / 255) * 10 + 0.5) : 6);

/**
 * THE OMBRE ON A BODY. On the head avatar it runs down the picture from 38% to
 * 85% - roughly eye level to the shoulders, which is where that crop puts the
 * roots and the tips. On a full body the picture is mostly legs, so the same
 * numbers would put the whole blend on the face. It is laid on the HAIR's own
 * span instead: from 30% of the way down the hair (below the crown, where the
 * avatar's starts) to the bottom of the lowest strand, where the tips are.
 * `from`/`to` are 0..1 of the square the painter draws on.
 */
export function bodyOmbre(heroId: string, mask: ImageData, oy: number, side: number): AvatarLook["ombre"] {
  const o = avatarLookFor(heroId).look.ombre;
  if (!o) return null;
  let top = -1, bottom = -1;
  const { width: w, height: h, data } = mask;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3]! > 0 && data[i]! < 128 && stepOf(data[i + 1]!) === 1) {
        if (top < 0) top = y;
        bottom = y;
        break;
      }
    }
  }
  if (top < 0) return null;
  const from = top + 0.3 * (bottom - top);
  return { from: (oy + from) / side, to: (oy + bottom) / side, stops: o.stops };
}

/**
 * The painter draws a SQUARE; the art is not. Both are centred on the same
 * square canvas - the same offset for both, so the mask stays on its pixels -
 * recoloured there, and the square is cut back to the art's own size.
 */
function paint(heroId: string, art: HTMLImageElement, mask: HTMLImageElement, ramp: RampData): string | null {
  const w = art.naturalWidth, h = art.naturalHeight, side = Math.max(w, h);
  const ox = Math.floor((side - w) / 2), oy = Math.floor((side - h) / 2);
  const square = (img: HTMLImageElement) => {
    const c = document.createElement("canvas");
    c.width = side; c.height = side;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, ox, oy, w, h);
    return c;
  };
  const m = square(mask);
  const md = m.getContext("2d")!.getImageData(ox, oy, w, h);
  const look: AvatarLook = { ...AVATAR_LOOK_OFF, ombre: bodyOmbre(heroId, md, oy, side) };
  const out = rampImageToCanvas(square(art), m, ramp, side, undefined, null, false, look);
  if (!out) return null;
  const cut = document.createElement("canvas");
  cut.width = w; cut.height = h;
  cut.getContext("2d")!.drawImage(out, ox, oy, w, h, 0, 0, w, h);
  return cut.toDataURL("image/png");
}
