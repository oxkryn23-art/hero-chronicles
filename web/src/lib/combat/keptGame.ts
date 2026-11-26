/**
 * ONE PHASER GAME KEPT FROM ONE BATTLE TO THE NEXT (2026-11-02).
 *
 * Every battle used to be a `new Phaser.Game`: a WebGL context, its shaders (Phaser's own, the pre-FX set,
 * the ramp and aura pipelines) and every texture the fight had loaded - the figures' sheets, the painted
 * effects - gone at its end and built again at the next one's start, decode and GPU upload included. Now a
 * battle's game is parked when the battle leaves the screen - its scene removed (the display list, timers,
 * tweens and the scene's own fields go with it), its loop asleep, its canvas out of the page - and the next
 * battle takes it and adds a fresh scene. What a game keeps across scenes - the texture manager, the global
 * animations, the pipelines, the blend modes - is what the battle code already treats as per game: every
 * texture it generates and every pipeline it installs is guarded by "exists already" (BattleSpriteScene.js,
 * spellFx.ts ensureFxTextures, rampPipeline.js, auraPipeline.js, phaserBlend.js).
 *
 * The figures' sheets are the bulk of what is kept, and a phone has little GPU memory to spare beside the
 * village's own game: over `budgetBytes` the largest sheets are let go (texture and animation together),
 * the painted effects and the small textures stay.
 *
 * Only a WebGL game whose context is alive is kept; anything else is destroyed as before.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Game = any;

const kept = new Map<string, Game>();

/** Phaser.WEBGL, without importing Phaser here. */
const WEBGL = 2;

function usable(game: Game): boolean {
  const r = game?.renderer;
  return !!game && game.isBooted && !game.pendingDestroy && !!game.canvas && r?.type === WEBGL && !!r.gl && !r.contextLost;
}

/**
 * Gone NOW, not at the next frame. Phaser's `destroy()` only marks the game and does the work on its
 * next step - and a parked game's loop is asleep, so that step never came: a game that failed to come
 * back left its canvas in the new battle's layer, the last battle's HUD frozen on it (its quit confirm
 * among it) over the new fight, taking the presses (2026-11-11). The canvas leaves the page here, and
 * a sleeping loop is woken for the one step that tears the game down.
 */
function destroy(game: Game) {
  try { game?.canvas?.remove(); } catch { /* noop */ }
  try { game?.destroy(true); } catch { /* noop */ }
  try { if (game?.loop && !game.loop.running) game.loop.wake(); } catch { /* noop */ }
}

/**
 * The game kept in `slot`, moved into `container` and running again - or null: build a new one. The
 * caller adds its scene to it.
 */
export function takeKeptGame(slot: string, container: HTMLElement): Game | null {
  const game = kept.get(slot);
  if (!game) return null;
  kept.delete(slot);
  if (!usable(game)) { destroy(game); return null; }
  try {
    container.appendChild(game.canvas);
    // Scale.RESIZE follows its parent: the new container, measured now and every resizeInterval after
    game.scale.parent = container;
    game.scale.getParentBounds();
    game.scale.refresh();
    game.loop.wake();
    return game;
  } catch {
    destroy(game);
    return null;
  }
}

/** A texture's size on the GPU, roughly: its pixels at 4 bytes, a third more for its mipmaps. */
function textureBytes(game: Game, key: string): number {
  try {
    const src = game.textures.get(key)?.source?.[0];
    return src ? Math.round(src.width * src.height * 4 * 1.33) : 0;
  } catch { return 0; }
}

/**
 * Let go of the largest textures `drop` allows until what is left is within `budgetBytes`. A texture
 * that has an animation of the same key (a figure's sheet) loses it too - an animation over a texture
 * that is gone draws nothing.
 */
export function pruneTextures(game: Game, budgetBytes: number, drop: (key: string) => boolean): number {
  const keys: string[] = game.textures.getTextureKeys();
  const sized = keys.map((k) => [k, textureBytes(game, k)] as const);
  let total = sized.reduce((a, [, b]) => a + b, 0);
  let freed = 0;
  for (const [key, bytes] of [...sized].sort((a, b) => b[1] - a[1])) {
    if (total <= budgetBytes) break;
    if (!drop(key)) continue;
    if (game.anims?.exists?.(key)) game.anims.remove(key);
    game.textures.remove(key);
    total -= bytes;
    freed += bytes;
  }
  return freed;
}

/**
 * Park `game` in `slot` for the next battle: its scene `sceneKey` removed, its loop asleep, its canvas
 * out of the page, its textures within `budgetBytes` (pruneTextures). False when it cannot be kept - the
 * caller destroys it as before. A game already parked in the slot is destroyed.
 */
export function keepGame(slot: string, game: Game, sceneKey: string, budgetBytes: number, drop: (key: string) => boolean): boolean {
  if (!usable(game)) return false;
  try {
    game.scene.remove(sceneKey);
    // removed mid-step, Phaser only queues the removal for the next step - which a sleeping loop never
    // takes: the scene would still be there, drawn, under the next one. Not kept then.
    if (game.scene.getScene?.(sceneKey)) return false;
    game.loop.sleep();
    game.canvas.remove();
    pruneTextures(game, budgetBytes, drop);
  } catch {
    return false;
  }
  const old = kept.get(slot);
  if (old && old !== game) destroy(old);
  kept.set(slot, game);
  return true;
}

/** The GPU budget a parked battle game keeps: a phone's is small (a touch screen with no fine pointer). */
export function keptBudgetBytes(): number {
  const phone = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches && !matchMedia("(pointer: fine)").matches;
  return (phone ? 160 : 1024) * 1024 * 1024;
}

/** A game that is not kept, gone at once with its canvas (see `destroy`): what a caller does when keepGame says no. */
export function destroyGame(game: Game) {
  destroy(game);
}

/** test-only: forget (and destroy) every parked game */
export function _dropKeptGames() {
  for (const g of kept.values()) destroy(g);
  kept.clear();
}

/** test-only: the game parked in `slot` */
export const _keptGame = (slot: string) => kept.get(slot) ?? null;
