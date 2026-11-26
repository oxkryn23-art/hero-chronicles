/**
 * The summoned hero's picture is swapped in once, before the ritual starts,
 * and never after: a picture that lands after its 6 s used to replace the
 * texture under the running ritual, and Phaser's render loop died on it
 * ("reading 'glTexture'", seen 2026-10-04 under load).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blankHeroTexture, HERO_KEY, loadHeroTexture, type HeroTextures } from "./heroArt";

/** A texture store that records what was done to it. */
function store(initial: string | null = null) {
  let current: unknown = initial;
  const log: string[] = [];
  const t: HeroTextures = {
    exists: (k) => k === HERO_KEY && current !== null,
    remove: (k) => { log.push(`remove ${k}`); current = null; },
    addImage: (k, img) => { log.push(`addImage ${k}`); current = img; },
    addCanvas: (k, c) => { log.push(`addCanvas ${k} ${c.width}x${c.height}`); current = c; },
  };
  return { t, log, current: () => current };
}

/** An image whose load the test decides. */
function image() {
  const img = { crossOrigin: "", src: "", onload: null as null | (() => void), onerror: null as null | (() => void) };
  return img as unknown as HTMLImageElement & { onload: () => void; onerror: () => void };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("the hero's picture", () => {
  it("in time: replaces whatever was under the key, and says so", async () => {
    const { t, log, current } = store("previous hero");
    const img = image();
    const p = loadHeroTexture(() => t, "/a.png", { makeImage: () => img });
    img.onload();
    expect(await p).toBe(true);
    expect(log).toEqual([`remove ${HERO_KEY}`, `addImage ${HERO_KEY}`]);
    expect(current()).toBe(img);
  });

  it("too late: is dropped, and never touches the texture the ritual is drawing", async () => {
    const { t, log, current } = store("previous hero");
    const img = image();
    const p = loadHeroTexture(() => t, "/a.png", { makeImage: () => img, timeoutMs: 6000 });
    await vi.advanceTimersByTimeAsync(6000);
    // false even though a picture (the previous hero's) is under the key
    expect(await p).toBe(false);
    img.onload(); // the picture lands while the ritual runs
    expect(log).toEqual([]);
    expect(current()).toBe("previous hero");
  });

  it("after an error: a late load is dropped too", async () => {
    const { t, log } = store(null);
    const img = image();
    const p = loadHeroTexture(() => t, "/a.png", { makeImage: () => img });
    img.onerror();
    expect(await p).toBe(false);
    img.onload();
    expect(log).toEqual([]);
  });

  it("without one: an earlier pull's picture is replaced by nothing", () => {
    const { t, log } = store("previous hero");
    blankHeroTexture(t, () => ({ width: 0, height: 0 }) as HTMLCanvasElement);
    expect(log).toEqual([`remove ${HERO_KEY}`, `addCanvas ${HERO_KEY} 1x1`]);
  });

  it("is the only way the ritual's host touches the key", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(process.cwd(), "src", "lib", "summon", "SummonRitualHost.svelte"), "utf8");
    expect(src).toMatch(/loadHeroTexture\(\(\) => scene\?\.textures, url\)/);
    expect(src).toMatch(/blankHeroTexture\(scene\.textures\)/);
    expect(src).not.toMatch(/textures\.(remove|addImage|addCanvas)\("hero"/);
  });
});
