/**
 * The world map's hover (Start.js setHover, the developer, 2026-10-29: the
 * Arena on Nelychbo's level): an open island under the pointer is lit, and the
 * host hears `region:hover` / `region:hout` for its card. The plaque and the
 * island are two overlapping zones - moving from one onto the other is not
 * leaving. A press that flies in, or the host covering the map, puts it out.
 *
 * Start.js extends Phaser.Scene at module scope: imported behind a bare global
 * Phaser and its methods called on a stand-in scene, as islandFly.test.ts does.
 */
import { beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error -- plain JS with no declarations, as Start.js
import { HOVER_LIT } from "./worldRegions.js";

let Start: { prototype: Record<string, (...a: unknown[]) => unknown> };
beforeAll(async () => {
  (globalThis as unknown as { Phaser: unknown }).Phaser = { Scene: class {}, Geom: { Rectangle: class {} } };
  // @ts-expect-error -- Start.js is plain JS with no declarations (as mapAssets.test.ts imports it)
  ({ Start } = (await import("./Start.js")) as never);
});

const mkVeil = () => { const v = { alpha: 0, setAlpha(a: number) { v.alpha = a; return v; } }; return v; };
function scene(locked: string[] = []) {
  const events: string[] = [];
  const veil = mkVeil();
  const others = { nelychbo: mkVeil(), hellvorge: mkVeil() };
  const s = {
    hovered: {} as Record<string, Set<string>>,
    veils: { arena: veil, ...others },
    locked: new Set(locked),
    // what WorldMapScene hands it: the regions with a hover card
    lightOnHover: new Set(["arena", ...HOVER_LIT]),
    // a tween lands at once
    tweens: { killTweensOf() {}, add(t: { targets: typeof veil; alpha: number }) { t.targets.alpha = t.alpha; } },
    events: { emit: (name: string, id: string) => events.push(`${name} ${id}`) },
  };
  const call = (m: string, ...a: unknown[]) => Start.prototype[m]!.apply(s, a);
  return { s, veil, others, events, call };
}

describe("an island under the pointer", () => {
  it("is lit and announced once, however the pointer crosses its plaque and its land", () => {
    const { veil, events, call } = scene();
    call("setHover", "arena", "island", true);
    expect(veil.alpha).toBeGreaterThan(0.1);
    call("setHover", "arena", "plaque", true); // onto the plaque, still on the island
    call("setHover", "arena", "island", false);
    expect(events).toEqual(["region:hover arena"]);
    expect(veil.alpha).toBeGreaterThan(0.1);
    call("setHover", "arena", "plaque", false);
    expect(events).toEqual(["region:hover arena", "region:hout arena"]);
    expect(veil.alpha).toBe(0);
  });

  it("a locked island is announced (its card says why) but never lit", () => {
    const { veil, events, call } = scene(["arena"]);
    call("setHover", "arena", "plaque", true);
    expect(events).toEqual(["region:hover arena"]);
    expect(veil.alpha).toBe(0);
  });

  it("lights Nelychbo exactly as the Arena (the developer, 2026-10-31), locked it stays dark", () => {
    const { veil, others, call } = scene();
    call("setHover", "nelychbo", "island", true);
    call("setHover", "arena", "island", true);
    expect(others.nelychbo.alpha).toBeGreaterThan(0.1);
    expect(others.nelychbo.alpha).toBe(veil.alpha);
    call("setHover", "nelychbo", "island", false);
    expect(others.nelychbo.alpha).toBe(0);
    const shut = scene(["nelychbo"]);
    shut.call("setHover", "nelychbo", "plaque", true);
    expect(shut.others.nelychbo.alpha).toBe(0);
  });

  it("lights only the islands the host names: not Fenrirs, open as it is", () => {
    const { others, events, call } = scene();
    call("setHover", "hellvorge", "island", true);
    expect(others.hellvorge.alpha).toBe(0);
    // still said, so a card could follow one day; WorldMapScene shows none for it
    expect(events).toEqual(["region:hover hellvorge"]);
  });

  it("clearHover takes the press's glow off the plaque too: no release comes under a flight", () => {
    const { s, call } = scene();
    const glow = { outerStrength: 5 };
    (s as unknown as { plaques: unknown }).plaques = { arena: { glow } };
    call("setHover", "arena", "plaque", true);
    call("clearHover");
    expect(glow.outerStrength).toBe(0);
  });

  it("clearHover puts out every light and says so - the host's card goes with it", () => {
    const { veil, events, call } = scene();
    call("setHover", "arena", "island", true);
    call("clearHover");
    expect(veil.alpha).toBe(0);
    expect(events).toEqual(["region:hover arena", "region:hout arena"]);
    call("clearHover"); // nothing hovered: nothing said
    expect(events).toHaveLength(2);
  });
});
