/**
 * One image per URL for the whole page: every Phaser window wrapper loads its
 * textures through `loadImages`, and the idle-time window preload
 * (windowPreload.ts) fills the same map ahead of time. A window opened after
 * the preload finds its images already decoded-ready and waits for none of
 * them; one opened during it joins the same in-flight load instead of
 * starting a second download.
 *
 * Same contract the wrappers had with their own `new Image()` loops: resolve
 * on load, on error, or after 2 s regardless, and hand back the element either
 * way (a missing texture must never block a window from opening).
 */

const cache = new Map<string, Promise<HTMLImageElement>>();

/** How long a window waits for one image before opening without it. */
const IMAGE_WAIT_MS = 2000;

export function loadImage(src: string, opts: { lowPriority?: boolean } = {}): Promise<HTMLImageElement> {
  let p = cache.get(src);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve) => {
      const img = new Image();
      // A background preload asks the browser to rank these below anything the
      // page needs right now; a window's own load keeps the default priority.
      if (opts.lowPriority) (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = "low";
      const done = () => resolve(img);
      img.onload = done;
      img.onerror = done;
      img.src = src;
      setTimeout(done, IMAGE_WAIT_MS);
    });
    cache.set(src, p);
  }
  return p;
}

/** A wrapper's `{ textureKey: url }` map, loaded in parallel. */
export async function loadImages(
  sources: Record<string, string>,
  opts: { lowPriority?: boolean } = {},
): Promise<Record<string, HTMLImageElement>> {
  const entries = await Promise.all(
    Object.entries(sources).map(async ([key, src]) => [key, await loadImage(src, opts)] as const),
  );
  return Object.fromEntries(entries);
}

/**
 * The same image, but only once it has really LOADED - never the 2 s cap's
 * half-loaded element. For a painter that copies the pixels into a canvas
 * and caches the result: drawing an image that has not arrived paints
 * nothing, and the cache would keep that nothing for the life of the page.
 *
 * That is how every frame of a window could vanish for good (2026-10-11):
 * on a first load the frame PNGs queue behind a screen's worth of avatar
 * requests, take longer than the cap, and the frames were painted empty.
 * Rejects when the image fails, so the caller caches no result at all.
 */
export async function loadedImage(src: string): Promise<HTMLImageElement> {
  const img = await loadImage(src);
  if (img.complete && img.naturalWidth > 0) return img;
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const ok = () => { off(); resolve(img); };
    const fail = () => { off(); reject(new Error(`image did not load: ${src}`)); };
    const off = () => { img.removeEventListener("load", ok); img.removeEventListener("error", fail); };
    img.addEventListener("load", ok);
    img.addEventListener("error", fail);
    // it may have settled between the check above and the listeners
    if (img.complete) (img.naturalWidth > 0 ? ok : fail)();
  });
}
