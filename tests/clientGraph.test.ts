/**
 * The repo-root `src/` modules that the CLIENT bundle imports must evaluate in
 * a browser — i.e. without `process`, `Buffer`, `__dirname` or `require`.
 *
 * WHY THIS FILE EXISTS. This project has now lost a page twice to the exact
 * same shape of mistake: a node-only global read at MODULE SCOPE in something
 * the client imports. Module scope is what makes it fatal — the throw happens
 * while the import graph is being evaluated, before any component mounts, so
 * there is no error boundary and nothing renders at all. A blank page, in
 * silence.
 *
 *   2026-08-?? — `Buffer`, reached through a third-party dependency.
 *   2026-09-03 — `process.env` in src/game/config.ts, the moment the client
 *                started importing that file (commit e2dce39). Found a day
 *                later, by loading the dev server.
 *
 * Neither was caught by anything: `npm run build`, `tsc --noEmit` and the full
 * test suite were green through both. That is not bad luck — none of them
 * evaluates the client graph in a browser-like global. The build in particular
 * is actively misleading here: Rollup tree-shook the offending constant out
 * entirely, so production worked while the dev server showed nothing.
 *
 * WHAT THIS TEST DOES. It derives the client's static import graph from
 * web/src/main.ts (no hand-written list — a new import is followed
 * automatically), keeps the repo-root `src/` modules it reaches, and imports
 * each one with `globalThis.process` deleted. That is a real evaluation, not a
 * text scan: it fails on the actual throw, wherever in the module it comes
 * from. Verified inversely — putting the bare `process.env` back into
 * config.ts fails this test with the same ReferenceError the browser showed.
 *
 * WHAT IT DELIBERATELY DOES NOT COVER, and why:
 *
 *  - `web/src/**` modules. They are written for the browser by definition;
 *    the interesting boundary is the code SHARED with the server, which is
 *    what `src/` is.
 *  - node_modules. A dependency resolved by Node gets its node build, while
 *    Vite pre-bundles the browser one with `process.env.NODE_ENV` substituted,
 *    so evaluating it here would report false failures. A node global reached
 *    through a dependency is NOT covered by this file; loading the dev server
 *    remains the only check for that one.
 *  - `.svelte` files. Not importable without a DOM + the svelte plugin, and
 *    main.ts itself mounts the app on import.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync, existsSync, statSync } from "node:fs";
import { resolve, dirname, relative, join, sep } from "node:path";

/** Every file reachable by STATIC import from the client entry point. */
function clientGraph(): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const resolveSpec = (from: string, spec: string): string | null => {
    if (!spec.startsWith(".")) return null; // bare specifier -> node_modules, out of scope
    const base = resolve(dirname(from), spec);
    for (const c of [base, `${base}.ts`, `${base}.js`, `${base}.svelte`, join(base, "index.ts")]) {
      if (existsSync(c) && statSync(c).isFile()) return c;
    }
    return null;
  };
  const queue = [resolve("web/src/main.ts")];
  while (queue.length) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    out.push(file);
    let src: string;
    try { src = readFileSync(file, "utf8"); } catch { continue; }
    // `import x from "y"` / `export { x } from "y"` — and side-effect `import "y"`.
    // Dynamic import() is deliberately NOT followed: it is a separate chunk,
    // loaded on demand, and a throw there does not blank the page.
    for (const m of src.matchAll(/^\s*(?:import|export)[^;'"]*?from\s*['"]([^'"]+)['"]/gm)) {
      const r = m[1] ? resolveSpec(file, m[1]) : null; if (r) queue.push(r);
    }
    for (const m of src.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) {
      const r = m[1] ? resolveSpec(file, m[1]) : null; if (r) queue.push(r);
    }
  }
  return out.map((p) => relative(process.cwd(), p).split(sep).join("/"));
}

const sharedModules = clientGraph()
  .filter((p) => p.startsWith("src/") && p.endsWith(".ts") && !p.endsWith(".test.ts"))
  .sort();

describe("client graph: shared src/ modules must evaluate without node globals", () => {
  it("finds the shared modules by walking the graph, not from a list", () => {
    // If this ever drops to zero the whole file has gone vacuous — most likely
    // because main.ts moved or an import style stopped matching the patterns
    // above. It is the guard on the guard.
    expect(sharedModules.length).toBeGreaterThan(0);
    // config.ts is the one that actually broke; if it stops being reachable,
    // that is a real change worth noticing rather than silently losing cover.
    expect(sharedModules).toContain("src/game/config.ts");
  });

  it.each(sharedModules)("%s evaluates with globalThis.process deleted", async (mod) => {
    const original = globalThis.process;
    let thrown: unknown = null;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      delete (globalThis as any).process;
      vi.resetModules();
      await import(/* @vite-ignore */ `/${mod}`);
    } catch (e) {
      thrown = e;
    } finally {
      globalThis.process = original;
    }
    expect(thrown, `${mod} threw while evaluating without process: ${String(thrown)}`).toBeNull();
  });
});
