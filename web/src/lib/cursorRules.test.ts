/**
 * The game has its own cursor (app.css: `--cursor`, `--cursor-pointer`). A rule
 * that writes the system's `cursor: pointer`, `default`, `grab` or `grabbing`
 * shows the system's hand or arrow over that one control, and nothing fails -
 * so this reads every stylesheet and component and names the rule.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { sourceFiles } from "./test/sourceFiles";

// From the repo, not from import.meta.url (see heroesLayout.test.ts).
const SRC = resolve(process.cwd(), process.cwd().endsWith("web") ? "src" : "web/src");

/** Files still waiting for the change, each with its reason. */
const PENDING: Record<string, string> = {
  // Not converted yet. Remove this row once it is.
  "lib/World.svelte": "its own cursor rules, not converted yet",
};

describe("the game's cursor", () => {
  it("is the only cursor any stylesheet names for a pointer, a grab or the default arrow", () => {
    const bare: string[] = [];
    for (const f of sourceFiles(SRC).filter((s) => /\.(svelte|css)$/.test(s.name))) {
      const rel = relative(SRC, f.path).replace(/\\/g, "/");
      if (PENDING[rel]) continue;
      f.text.split(/\r?\n/).forEach((line, i) => {
        if (/cursor:\s*(pointer|default|grab|grabbing)\s*[;}]/.test(line)) bare.push(`${rel}:${i + 1}`);
      });
    }
    expect(bare).toEqual([]);
  });

  it("defines both cursors once, in app.css", () => {
    const css = readFileSync(join(SRC, "app.css"), "utf8");
    expect(css).toMatch(/--cursor: url\("\/ui\/cursor\/cursor\.png"\) 1 2, auto;/);
    expect(css).toMatch(/--cursor-pointer: url\("\/ui\/cursor\/cursor-pointer\.png"\) 1 2, pointer;/);
  });
});
