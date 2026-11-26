/**
 * Whether this build carries the dev-only screens (Sprite Lab, Try Spells,
 * the anim/flip/world-map/sprite test scenes).
 *
 * False only in a release build (`vite build --mode release`): Vite replaces
 * `import.meta.env.MODE` with a literal, so every `DEV_SCENES && ...` folds to
 * false and Rollup drops the screens. The release build then checks they are
 * really gone (web/devOnlyModules.ts). Dev (:5173) and a plain `vite build`
 * keep them; inside the game they still need `account.devTools` as well.
 */
export const DEV_SCENES: boolean = import.meta.env.MODE !== "release";
