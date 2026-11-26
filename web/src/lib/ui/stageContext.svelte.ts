/**
 * The stage's live resolution, shared with every box inside it.
 *
 * A frame is painted into a bitmap at the size it will really occupy, so the
 * whole window has to agree on one number. Passing it down as a prop would mean
 * every component in the kit carrying an argument that none of them use for
 * anything else, so it goes through Svelte context instead: `Stage` provides
 * it, every `Box` reads it, and a box rendered outside a stage falls back to 1
 * rather than failing.
 */
import { getContext, setContext } from "svelte";

const KEY = Symbol("ui.stage.resolution");

/** Called by Stage. The getter is what is stored, so readers stay reactive. */
export function provideStageResolution(get: () => number): void {
  setContext(KEY, get);
}

/** The stage's current resolution, or 1 outside a stage. */
export function stageResolutionOf(): () => number {
  return getContext<(() => number) | undefined>(KEY) ?? (() => 1);
}

/**
 * Frames, tints and glows are painted into caches asynchronously, and the
 * components that read those caches have no other reason to re-render when one
 * fills — every input to `frameUrl` is unchanged. This counter is that signal:
 * a window bumps it once its `warm*` calls resolve, and anything reading a
 * cache reads this too.
 */
let painted = $state(0);

export function paintTick(): number {
  return painted;
}

export function bumpPaint(): void {
  painted += 1;
}
