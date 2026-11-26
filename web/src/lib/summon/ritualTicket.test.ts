/**
 * The summon ritual starts once the pull's art is painted, unless the pull was
 * skipped meanwhile. That check must not compare a $state value with the
 * object that went into it: Svelte hands back a proxy, the comparison is
 * always "different", and the ×10 ritual never started (2026-10-02).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const src = readFileSync(resolve(__dirname, "..", "Summon.svelte"), "utf8");

describe("Summon.svelte - is this pull still the one being shown?", () => {
  it("never compares the pending $state against the pull that was put into it", () => {
    expect(src).not.toMatch(/pending(Batch|Single)\s*!==\s*pulls?\b/);
    expect(src).toMatch(/let pendingBatch = \$state</);
  });

  it("asks a plain ticket instead, moved on by every pull and every ritual end", () => {
    expect(src).toMatch(/^\s*let ritualTicket = 0;/m);
    expect((src.match(/if \(ticket !== ritualTicket\) return;/g) ?? []).length).toBe(2);
    expect((src.match(/ritualTicket\+\+;/g) ?? []).length).toBe(2);
  });
});
