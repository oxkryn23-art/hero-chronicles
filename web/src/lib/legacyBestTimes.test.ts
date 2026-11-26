/**
 * Best times saved under the dungeon ids before the rename of 2026-10-03 are
 * moved to the new ids, once.
 */
import { describe, expect, it } from "vitest";
import { migrateBestTimes } from "./legacyBestTimes";

function store(init: Record<string, string>) {
  const m = new Map(Object.entries(init));
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe("migrateBestTimes", () => {
  it("moves a best time from an old id to its new id", () => {
    const s = store({ "hc_best:forest-1": "31497", "hc_best:cave-2": "120000" });
    migrateBestTimes(s);
    expect(Object.fromEntries(s.m)).toEqual({ "hc_best:nelychbo-1": "31497", "hc_best:hellvorge-1": "120000" });
  });

  it("keeps the faster time when both ids have one, and a second run changes nothing", () => {
    const s = store({ "hc_best:forest-1": "31000", "hc_best:nelychbo-1": "35000", "hc_best:tower-3": "9000" });
    migrateBestTimes(s);
    migrateBestTimes(s);
    expect(Object.fromEntries(s.m)).toEqual({ "hc_best:nelychbo-1": "31000", "hc_best:tower-3": "9000" });
  });
});
