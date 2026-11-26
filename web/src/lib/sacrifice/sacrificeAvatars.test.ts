/**
 * Sacrifice paints the grid's avatars, and the "receives the XP" avatar only
 * for the ONE hero it shows. It used to paint the big size for every hero up
 * front - 122 avatars, ~20 s of GPU on a 60-hero account, for pictures the
 * screen never drew (2026-10-02).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const src = readFileSync(resolve(__dirname, "Sacrifice.svelte"), "utf8");

describe("Sacrifice.svelte - which avatars it paints", () => {
  it("the receiver's size comes from the hero shown, not from the roster", () => {
    expect(src).toMatch(/const t = target;/);
    expect(src).toMatch(/avatarSpec\(t, TARGET\.slot\)/);
    // the roster loop paints one size: the grid's
    const rosterWarm = src.slice(src.indexOf("await warmHeroAvatars(heroes"), src.indexOf("const avatarSpec"));
    expect(rosterWarm).toMatch(/avatarSpec\(h, GRID\.size\)/);
    expect(rosterWarm).not.toMatch(/TARGET/);
  });
});
