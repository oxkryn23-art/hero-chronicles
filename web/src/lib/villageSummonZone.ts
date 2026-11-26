/**
 * Where the Summon Platform can be pressed: the red blob in the developer's
 * summonMask.png, nudged by the manual tweak below. ONE computation, used by
 * the village's Phaser scene for its hit zone and by VillageScene.svelte's
 * DOM stand-in for it, so the two cannot drift apart.
 *
 * Why a stand-in exists: while the Phaser village is not running there is no
 * zone at all - the static village picture underneath looks the same, but
 * the platform cannot be pressed and the tutorial has nothing to point at.
 * That is the case with no WebGL from the start, and for the whole of a
 * reboot after the WebGL context is lost (VillageScene's "Resilience 2"),
 * which under load can take long or, lost again mid-boot, never finish:
 * "Open the Summon Platform." with no pointer for two minutes (seen
 * 2026-10-04; a forced context loss reproduces the missing pointer).
 */

/** Manual tweak on top of the mask-derived area (+X right, scale <1 shrinks), in 1280x720 design px. */
export const SUMMON_OFFSET_X = 14;
export const SUMMON_OFFSET_Y = 0;
export const SUMMON_SCALE = 0.88;

export interface Ellipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/**
 * The bounding ellipse of the red pixels (strong R, weak G/B, visible alpha)
 * of an `sw` x `sh` RGBA sample, in a `W` x `H` stage. null when there are none.
 */
export function redRegion(px: ArrayLike<number>, sw: number, sh: number, W: number, H: number): Ellipse | null {
  let minX = sw, minY = sh, maxX = -1, maxY = -1, count = 0;
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const i = (y * sw + x) * 4;
      if (px[i + 3]! > 40 && px[i]! > 160 && px[i + 1]! < 110 && px[i + 2]! < 110) {
        count++;
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (!count) return null;
  return {
    cx: ((minX + maxX) / 2 / sw) * W,
    cy: ((minY + maxY) / 2 / sh) * H,
    rx: Math.max(8, ((maxX - minX) / 2 / sw) * W),
    ry: Math.max(8, ((maxY - minY) / 2 / sh) * H),
  };
}

/** The platform's hit ellipse from the mask's red region, `ss` = the stage's supersample factor. */
export function summonEllipse(region: Ellipse, ss: number): Ellipse {
  return {
    cx: region.cx + SUMMON_OFFSET_X * ss,
    cy: region.cy + SUMMON_OFFSET_Y * ss,
    rx: region.rx * SUMMON_SCALE,
    ry: region.ry * SUMMON_SCALE,
  };
}

/** The mask's sample width: what the scene's findRedRegion has always used. */
export const MASK_SAMPLE_W = 128;

/**
 * The platform's hit ellipse as FRACTIONS of the mask - and so of the village
 * picture, which has the mask's aspect - read in the browser, for the DOM
 * stand-in. Sampled at the scene's own 128x72. Resolves null if the mask does
 * not load within 2 s (onload/onerror plus a timeout: `img.decode()` can hang).
 */
export function summonZoneFromMask(url: string): Promise<Ellipse | null> {
  return new Promise((resolve) => {
    const W = 1280, H = 720; // the design stage; the result is divided back out
    const img = new Image();
    let done = false;
    const finish = (z: Ellipse | null) => { if (!done) { done = true; resolve(z); } };
    img.onload = () => {
      try {
        const sw = MASK_SAMPLE_W, sh = Math.max(1, Math.round((sw * H) / W));
        const cnv = document.createElement("canvas");
        cnv.width = sw; cnv.height = sh;
        const ctx = cnv.getContext("2d");
        if (!ctx) return finish(null);
        ctx.drawImage(img, 0, 0, sw, sh);
        const region = redRegion(ctx.getImageData(0, 0, sw, sh).data, sw, sh, W, H);
        if (!region) return finish(null);
        const e = summonEllipse(region, W / 1280);
        finish({ cx: e.cx / W, cy: e.cy / H, rx: e.rx / W, ry: e.ry / H });
      } catch { finish(null); }
    };
    img.onerror = () => finish(null);
    setTimeout(() => finish(null), 2000);
    img.src = url;
  });
}
