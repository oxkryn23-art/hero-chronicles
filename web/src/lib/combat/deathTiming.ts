/**
 * The death-fade budget, shared by the two files that both need it.
 *
 * It used to be a literal in each: BattleSpriteScene.js runs the fade, and
 * Battle.svelte adds it to a `dead` clip's own length to decide how long to
 * keep a corpse in the render list. Both said 400 and each carried a comment
 * pointing at the other -- the same "a copy that promises to mirror" shape
 * that produced the dot-bleed (5cb4506) and gargoyle (139b743) bugs.
 *
 * It lives HERE, in its own module, rather than being exported from
 * BattleSpriteScene.js, because that file declares `class ... extends
 * Phaser.Scene` at MODULE SCOPE: `globalThis.Phaser` is only set later, by its
 * wrapper's dynamic import, so a plain `import` of it from Battle.svelte
 * throws `ReferenceError: Phaser is not defined` while the module is being
 * evaluated -- verified, not assumed. That is the same failure mode as the
 * `Buffer is not defined` blank-page bug: a module-eval throw aborts the whole
 * import graph before anything renders. This file imports nothing, so it is
 * safe from either side.
 */
export const DEATH_FADE_MS = 400;
