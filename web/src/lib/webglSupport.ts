/**
 * Whether this browser can start WebGL at all - asked ONCE, when the game
 * starts (main.ts).
 *
 * The village, the world map, the summon, the result windows and every
 * battle are Phaser scenes drawn with WebGL. Each grew its own no-WebGL
 * fallback, and none of them is a game: the village's is a picture whose
 * Summon Platform could not be pressed until 2026-10-04, and the tutorial
 * walked without WebGL stopped at the summon's result (`summon-ok`), whose
 * fallback has no OK to point at. Rather than patch scene after scene, a
 * browser without WebGL is told so up front, and how to turn it on
 * (NoWebgl.svelte) - the developer's call, 2026-10-04.
 *
 * The probe's context is released at once: leaked probe contexts count
 * against the browser's limit, which is what the scenes' own probes found.
 */
export function webglAvailable(doc: Document = document): boolean {
  try {
    const canvas = doc.createElement("canvas");
    const gl = (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}
