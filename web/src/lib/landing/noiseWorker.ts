/**
 * The mist's noise texture, made off the main thread (mist.ts): 256 x 256 cubic samples take ~40 ms on a desktop
 * and four times that on a slow phone, and the loading screen asks for it while the game's own script is being
 * parsed - nothing else may wait for it.
 */
import { tileNoise } from "./noise";

self.onmessage = () => {
  const n = tileNoise();
  (self as unknown as Worker).postMessage(n, [n.buffer]);
};
