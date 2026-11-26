import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("index.html", () => {
  it("has no inline script (the server's CSP is script-src 'self')", () => {
    const html = readFileSync(resolve(process.cwd(), "index.html"), "utf8");
    const inline = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)].filter((m) => !/\bsrc=/.test(m[1]!));
    expect(inline).toEqual([]);
  });
});
