/**
 * The summoned hero's picture, under the fixed texture key the ritual draws
 * with ("hero").
 *
 * The texture is swapped ONCE per pull, before the ritual starts, and never
 * after. The host used to give the picture 6 s and then start the ritual
 * without it - but the picture's own load kept going, and when it landed it
 * removed and re-added "hero" while the ritual was drawing it. Phaser then
 * drew an image whose texture was gone: "Cannot read properties of null
 * (reading 'glTexture')" inside the render loop, which ends the loop for good
 * (seen 2026-10-04 with five browsers at once, 31 s after "no art for this
 * hero"). The same timeout also answered "yes" whenever the PREVIOUS pull's
 * picture was still under the key, so the ritual showed the wrong hero.
 */

export const HERO_KEY = "hero";

/** The slice of a Phaser TextureManager this touches. */
export interface HeroTextures {
  exists(key: string): boolean;
  remove(key: string): unknown;
  addImage(key: string, img: HTMLImageElement): unknown;
  addCanvas(key: string, canvas: HTMLCanvasElement): unknown;
}

/**
 * Load `url` and put it under HERO_KEY. Resolves true only when this pull's
 * picture is the one under the key. Settles exactly once: a picture that
 * arrives after the timeout or an error is dropped, never swapped in.
 */
export function loadHeroTexture(
  textures: () => HeroTextures | null | undefined,
  url: string,
  { timeoutMs = 6000, makeImage = () => new Image() }: { timeoutMs?: number; makeImage?: () => HTMLImageElement } = {},
): Promise<boolean> {
  return new Promise((resolve) => {
    if (!textures()) return resolve(false);
    let settled = false;
    const settle = (ok: boolean) => { if (!settled) { settled = true; resolve(ok); } };
    const img = makeImage();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (settled) return; // too late: the ritual may be drawing the key already
      const t = textures();
      if (!t) return settle(false);
      try {
        // Replaced every pull: the key is fixed and the picture is not.
        if (t.exists(HERO_KEY)) t.remove(HERO_KEY);
        t.addImage(HERO_KEY, img);
        settle(true);
      } catch { settle(false); }
    };
    img.onerror = () => settle(false);
    // A hung decode must not hang the ritual.
    setTimeout(() => settle(false), timeoutMs);
    img.src = url;
  });
}

/**
 * Nobody on the platform: a 1x1 transparent picture under HERO_KEY, replacing
 * whatever an earlier pull left there. Called before the ritual starts, never
 * during it.
 */
export function blankHeroTexture(textures: HeroTextures, makeCanvas = () => document.createElement("canvas")): void {
  if (textures.exists(HERO_KEY)) textures.remove(HERO_KEY);
  const c = makeCanvas();
  c.width = 1; c.height = 1;
  textures.addCanvas(HERO_KEY, c);
}
