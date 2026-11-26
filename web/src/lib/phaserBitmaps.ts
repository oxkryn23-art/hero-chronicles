/**
 * PHASER'S IMAGES DECODED OFF THE MAIN THREAD - for a game that asks (2026-11-02).
 *
 * Phaser's loader turns a downloaded image into an <img> and hands that to WebGL. Chrome decodes an
 * <img> lazily, so the decode happens INSIDE texImage2D, on the main thread, the moment the texture is
 * made: measured in Chrome on this machine, 110-160 ms for one 2800 x 3096 sheet, and `img.decode()`
 * first changes nothing. A battle's start was ~1.5 s of it (walk.cjs --perf --profile).
 *
 * In a game that opted in (`useBitmapImages`), an image file is decoded by createImageBitmap instead -
 * on the browser's decoder threads - and Phaser is handed the bitmap: its texImage2D only uploads
 * (27-43 ms for the same sheets).
 *
 * THE SAME TEXELS. Phaser uploads with UNPACK_PREMULTIPLY_ALPHA on and FLIP_Y off (WebGLTextureWrapper's
 * defaults); WebGL ignores both for an ImageBitmap and takes them from the bitmap, so it is made
 * premultiplied, unflipped, with the default colour handling. Read back from the GPU in Chrome
 * (tools/decode_check/check.cjs): a PNG
 * through this path is texel for texel the PNG through an <img>. A WebP is not - Chrome's WebP decoder
 * premultiplies with its own rounding, 1 level apart on ~12 % of the bytes of a sheet's semi-transparent
 * edge (sheetFormat.ts, where a sheet's format is chosen, says what that decided).
 *
 * THE BITMAP IS LET GO ONCE IT IS ON THE GPU. A bitmap keeps its decoded pixels in memory for as long as
 * it is held, and Phaser holds its source for good: 20 sheets cost Chrome 709 MB that way against
 * 125 MB as <img> (measured). So right after Phaser has made the texture, a bitmap of at least
 * `minPixels` is closed and the texture's source becomes an <img> of the same downloaded bytes, which
 * decodes only if anything ever reads it: WebGL again after a lost context, or a reader of the picture.
 * Before that, `beforeRelease` may take what it needs from the decoded pixels (the battle's click
 * shapes, BattleSpriteScene.js hitSample). A smaller bitmap - the effect sheets, the painted effects,
 * the bolt, the aura shapes - stays as it is: their readers want them whole and at once.
 *
 * Anything else - no createImageBitmap, a game that did not opt in, a response that is not a Blob, a
 * normal map's linked pair, a decode that fails - goes Phaser's own way, unchanged.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export interface BitmapImages {
  /** A bitmap of at least this many pixels is let go once uploaded (see the top). */
  minPixels: number;
  /** Called with the decoded bitmap of a file about to be let go - spritesheets carry their `config`. */
  beforeRelease?: (key: string, bitmap: ImageBitmap, file: { config?: { frameWidth?: number; frameHeight?: number } }) => void;
}

/** How the bitmap is made: what Phaser's upload flags asked of an <img> (see the top). */
export const BITMAP_OPTIONS: ImageBitmapOptions = { premultiplyAlpha: "premultiply", colorSpaceConversion: "default" };

const INSTALLED = Symbol.for("hc.phaserBitmaps");
const OPT_IN = Symbol.for("hc.phaserBitmaps.game");

/** Decode this game's image files with createImageBitmap (see the top). */
export function useBitmapImages(game: Any, opts: BitmapImages): void {
  if (game) game[OPT_IN] = opts;
}

const optOf = (file: Any): BitmapImages | null => file?.loader?.systems?.game?.[OPT_IN] ?? null;

/**
 * Swap a texture's source from `bitmap` to a lazily decoded <img> of `blob`, and close the bitmap.
 * Exported for the tests.
 */
export function releaseBitmap(file: Any, bitmap: ImageBitmap, blob: Blob, opts: BitmapImages): boolean {
  const source = file?.cache?.get?.(file.key)?.source?.[0];
  if (!source || source.image !== bitmap) return false;
  opts.beforeRelease?.(file.key, bitmap, file);
  const img = new Image();
  const url = URL.createObjectURL(blob);
  img.onload = img.onerror = () => URL.revokeObjectURL(url);
  img.src = url;
  source.image = img;
  if (source.glTexture && source.glTexture.pixels === bitmap) source.glTexture.pixels = img;
  file.data = img;
  bitmap.close();
  return true;
}

/**
 * A PICTURE A SCENE ADDS ITSELF (`textures.addImage`), decoded off the main thread: its bytes fetched and
 * made a bitmap as BITMAP_OPTIONS. The chest and the smoke behind the team select loaded theirs as plain
 * <img>s before booting, so the decode ran inside create()'s texImage2D - the chest's ~400 ms task on the
 * phone profile once its pictures became the slower-to-decode WebP (2026-11-02). Where the bitmap is not
 * there within `timeoutMs`, or cannot be made, an <img> loaded as before (the same cap); null never.
 */
export async function decodedPicture(src: string, timeoutMs = 2000): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function" && typeof fetch === "function") {
    const bitmap = await Promise.race([
      fetch(src).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status))))).then((b) => createImageBitmap(b, BITMAP_OPTIONS)),
      new Promise<null>((done) => setTimeout(() => done(null), timeoutMs)),
    ]).catch(() => null);
    if (bitmap) return bitmap;
  }
  const img = new Image();
  await new Promise<void>((done) => {
    img.onload = () => done();
    img.onerror = () => done();
    img.src = src;
    setTimeout(done, timeoutMs);
  });
  return img;
}

/** Patch Phaser's image files once: opted-in games decode through createImageBitmap. Idempotent. */
export function installBitmapImages(Phaser: Any): void {
  const FileTypes = Phaser?.Loader?.FileTypes;
  const ImageFile = FileTypes?.ImageFile;
  if (!ImageFile || ImageFile.prototype[INSTALLED] || typeof createImageBitmap !== "function") return;
  const PROCESSING = Phaser.Loader.FILE_PROCESSING;
  const ownProcess = ImageFile.prototype.onProcess;
  ImageFile.prototype.onProcess = function onProcess(this: Any) {
    const blob = this.xhrLoader?.response;
    if (!optOf(this) || !(blob instanceof Blob) || this.linkFile) return ownProcess.call(this);
    this.state = PROCESSING;
    createImageBitmap(blob, BITMAP_OPTIONS).then(
      (bitmap) => { this.data = bitmap; this.bitmapBlob = blob; this.onProcessComplete(); },
      () => ownProcess.call(this),
    );
  };
  // after Phaser has made (and uploaded) the texture, a big bitmap is let go
  for (const T of [ImageFile, FileTypes.SpriteSheetFile]) {
    if (!T || Object.prototype.hasOwnProperty.call(T.prototype, INSTALLED)) continue;
    const ownAdd = T.prototype.addToCache;
    T.prototype.addToCache = function addToCache(this: Any) {
      ownAdd.call(this);
      const opts = optOf(this), bitmap = this.data;
      if (!opts || !this.bitmapBlob || typeof ImageBitmap === "undefined" || !(bitmap instanceof ImageBitmap)) return;
      if (bitmap.width * bitmap.height < opts.minPixels) return;
      releaseBitmap(this, bitmap, this.bitmapBlob, opts);
      this.bitmapBlob = null;
    };
    T.prototype[INSTALLED] = true;
  }
}
