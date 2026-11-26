/**
 * A release build writes no console line per battle event:
 * every console call in the battle's own component sits behind
 * `import.meta.env.DEV`, which Vite folds to false in a build and drops with
 * the code under it. The release bundle itself is checked by the launch's
 * build step (no "[battle-events]" in web/dist); this keeps the source
 * honest between builds.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Battle.svelte console output", () => {
  it("every console.log is inside an import.meta.env.DEV branch", () => {
    const lines = readFileSync(resolve(__dirname, "Battle.svelte"), "utf8").split(/\r?\n/);
    const logs = lines.flatMap((l, i) => (/console\.log\(/.test(l) ? [i] : []));
    expect(logs.length).toBeGreaterThan(0);
    for (const i of logs) {
      // The guard on the same line, or opening a block within the 3 lines above.
      const near = lines.slice(Math.max(0, i - 3), i + 1).join("\n");
      expect(near, `Battle.svelte:${i + 1} logs outside a DEV branch`).toMatch(/import\.meta\.env\.DEV/);
    }
  });
});
