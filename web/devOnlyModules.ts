/**
 * The web client's dev-only screens, and the check that keeps them out of a
 * release build.
 *
 * These are the developer's authoring and test screens. Server-side, everything
 * they could change is already behind DEV_TOOLS (the publish routes 404 on a
 * live server), but the screens themselves used to ship in every build and
 * open from a URL parameter on the public page (`?spritelab`, `?anim`,
 * `?fliptest`, `?worldmap`, `?spritetest`), with no login - and Sprite Lab
 * starts downloading 25-53 MB models on a click.
 *
 * A release build (`vite build --mode release`, what the deploy runs)
 * compiles them out: `src/lib/devScenes.ts` is false
 * there, every mount and URL parameter sits behind it, and Rollup drops the
 * modules. `refuseDevOnlyModules` below then FAILS the build if any of them is
 * still in the bundle - so a new import of one of them, outside the gate,
 * stops a release instead of shipping. A plain `vite build` (the developer's
 * local :8787) is unchanged and keeps them all.
 *
 * Lives outside `src/` because vite.config.ts imports it, and that runs in
 * Node before any `import.meta.env` exists.
 */

/** Paths relative to `web/`. Every one must exist (devOnlyModules.test.ts). */
export const DEV_ONLY_MODULES = [
  "src/lib/SpriteLab.svelte",
  "src/lib/TrySpells.svelte",
  "src/lib/SpellLab.svelte",
  "src/lib/SpriteAnim.svelte",
  "src/lib/WorldMapTest.svelte",
  "src/lib/SpriteTestScene.svelte",
  "src/lib/FlipTest.svelte",
] as const;

/** The Vite mode a release is built in. */
export const RELEASE_MODE = "release";

/** Every dev-only module among `moduleIds` (Rollup's absolute ids, any slash). */
export function devOnlyModulesIn(moduleIds: Iterable<string>): string[] {
  const hits: string[] = [];
  for (const id of moduleIds) {
    const path = id.replace(/\\/g, "/").replace(/\?.*$/, "");
    for (const dev of DEV_ONLY_MODULES) {
      if (path.endsWith(`/web/${dev}`)) hits.push(dev);
    }
  }
  return [...new Set(hits)].sort();
}

/**
 * Every `window.__name = ...` in `code`: a console handle onto a Phaser game
 * or a component's insides, which Try Spells and the tools read on a dev
 * stack (tools/battle_positions, tools/figure_scale and the like). Nine of them
 * shipped to players until 2026-10-18; each now sits behind DEV_SCENES. A
 * `delete window.__name` is not one, and neither are the libraries' own
 * version marks (LIBRARY_GLOBALS).
 */
export function debugHandlesIn(code: string): string[] {
  const found = new Set<string>();
  for (const m of code.matchAll(/\bwindow\.(__[A-Za-z0-9_$]+)\s*=(?!=)/g)) {
    if (!LIBRARY_GLOBALS.has(m[1]!)) found.add(m[1]!);
  }
  return [...found].sort();
}

/** What three.js (its version, against two copies loaded) and Svelte (its version) set themselves. */
const LIBRARY_GLOBALS = new Set(["__THREE__", "__svelte"]);

interface BundleChunk {
  type: string;
  code?: string;
  modules?: Record<string, { renderedLength?: number }>;
}

/**
 * A Vite plugin that fails a release build carrying any dev-only module.
 * Does nothing in any other mode.
 */
export function refuseDevOnlyModules() {
  let mode = "";
  return {
    name: "refuse-dev-only-modules",
    apply: "build" as const,
    configResolved(config: { mode: string }) {
      mode = config.mode;
    },
    generateBundle(this: { error(msg: string): never }, _options: unknown, bundle: Record<string, BundleChunk>) {
      if (mode !== RELEASE_MODE) return;
      const ids: string[] = [];
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk" || !chunk.modules) continue;
        // Rollup still lists a module whose code was all tree-shaken away,
        // with a renderedLength of 0. Only code that actually ships counts.
        for (const [id, mod] of Object.entries(chunk.modules)) {
          if ((mod.renderedLength ?? 1) > 0) ids.push(id);
        }
      }
      const hits = devOnlyModulesIn(ids);
      if (hits.length > 0) {
        this.error(
          `release build refused: dev-only module(s) in the bundle: ${hits.join(", ")}.\n` +
            "Something imports them outside the DEV_SCENES gate (src/lib/devScenes.ts).",
        );
      }
      const handles = [...new Set(Object.values(bundle).flatMap((c) => (c.type === "chunk" && c.code ? debugHandlesIn(c.code) : [])))].sort();
      if (handles.length > 0) {
        this.error(
          `release build refused: debug handle(s) in the bundle: ${handles.map((h) => `window.${h}`).join(", ")}.\n` +
            "Set them behind DEV_SCENES (src/lib/devScenes.ts), as BattleSpriteScene.svelte does.",
        );
      }
    },
  };
}
