/// <reference lib="webworker" />
/**
 * The PNG encoder of pngEncode.ts, in its own thread: a canvas's pixels arrive as an ImageBitmap, are
 * drawn onto an OffscreenCanvas of the same size and encoded there.
 */
self.onmessage = async (e: MessageEvent<{ id: number; bitmap: ImageBitmap }>) => {
  const { id, bitmap } = e.data;
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await canvas.convertToBlob({ type: "image/png" });
    (self as unknown as Worker).postMessage({ id, blob });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
