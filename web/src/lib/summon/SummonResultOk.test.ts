/**
 * The summon result's OK closes on RELEASE (2026-10-03). It used to close on
 * pointerdown, which took the tutorial's target away before the press ended:
 * the coach counts a press only when its down AND its up land on the target,
 * so the "summon-ok" step never advanced and the tutorial stopped after the
 * first x10 summon. Driven here through the zone's own handlers, the way
 * Phaser calls them.
 */
import { beforeAll, describe, expect, it } from "vitest";

type Handler = (p: { getDistance: () => number }) => void;

/** A Phaser zone stand-in that keeps the handlers it is given. */
function fakeZone() {
  const on: Record<string, Handler[]> = {};
  const zone = {
    on: (ev: string, fn: Handler) => { (on[ev] ??= []).push(fn); return zone; },
    setOrigin: () => zone,
    setInteractive: () => zone,
    fire: (ev: string, travelled: number) => (on[ev] ?? []).forEach((fn) => fn({ getDistance: () => travelled })),
  };
  return zone;
}

let addOkZone: (this: unknown, x: number, y: number, w: number, h: number) => ReturnType<typeof fakeZone>;

beforeAll(async () => {
  // The scene extends the global Phaser.Scene the page loads from a script tag.
  (globalThis as { Phaser?: unknown }).Phaser = { Scene: class {} };
  const mod = await import("./SummonResultScene.js");
  addOkZone = mod.SummonResultScene.prototype.addOkZone;
});

function scene() {
  const s = { closed: 0, okZone: null as unknown, onClose: () => { s.closed++; }, add: { zone: () => fakeZone() } };
  const zone = addOkZone.call(s, 0, 0, 100, 40);
  return { s, zone };
}

describe("the summon result's OK", () => {
  it("is the target the tutorial points at", () => {
    const { s, zone } = scene();
    expect(s.okZone).toBe(zone);
  });

  it("does not close while the button is held - the tutorial's target stays until the release", () => {
    const { s, zone } = scene();
    zone.fire("pointerdown", 0);
    expect(s.closed).toBe(0);
    expect(s.okZone).toBe(zone);
  });

  it("closes on the release", () => {
    const { s, zone } = scene();
    zone.fire("pointerdown", 0);
    zone.fire("pointerup", 2);
    expect(s.closed).toBe(1);
  });

  it("a drag that ends on it does not close it", () => {
    const { s, zone } = scene();
    zone.fire("pointerup", 40);
    expect(s.closed).toBe(0);
  });
});
