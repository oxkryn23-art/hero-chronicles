/**
 * heroAvatar.ts since the avatars are baked files (2026-10-02): the url is the
 * hero's OWN file for that kind, answered at once; `warmHeroAvatars` only loads
 * files, one callback per file that lands, and a file that fails is an error in
 * the console - never a substitute.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { warmHeroAvatars, heroAvatarUrl } from "./heroAvatar";
import { avatarOf } from "../heroArt";

/** Stand-in Image: `src` decides whether it loads or fails, on the next tick. */
const requested: string[] = [];
const failing = new Set<string>();
class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 0;
  set src(url: string) {
    requested.push(url);
    setTimeout(() => {
      if (failing.has(url)) this.onerror?.();
      else { this.naturalWidth = 256; this.onload?.(); }
    }, 0);
  }
}
const spec = (seedId: string, size = 128, framed = true) =>
  ({ avatarUrl: avatarOf(seedId) ?? "", seedId, element: "fire", size, framed });

describe("heroAvatarUrl", () => {
  it("is the hero's own baked file for that kind - a variant's, not its base's head", () => {
    expect(heroAvatarUrl(spec("feekfire"))).toMatch(/^\/heroes\/baked\/avatars\/feekfire\/128-slot\.png\?v=\w+$/);
    expect(heroAvatarUrl(spec("feekfire", 176, false))).toMatch(/\/feekfire\/176\.png\?/);
    expect(heroAvatarUrl({ ...spec("feekfire", 144), dim: true })).toMatch(/\/feekfire\/144-slot-dim\.png\?/);
  });

  it("is empty, and an error, for a kind nobody baked", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(heroAvatarUrl(spec("feekfire", 99))).toBe("");
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("is empty for a hero with no head avatar at all", () => {
    expect(heroAvatarUrl({ avatarUrl: "", seedId: "skeleton", element: "dark", size: 128, framed: true })).toBe("");
  });
});

describe("warmHeroAvatars", () => {
  const RealImage = globalThis.Image;
  beforeEach(() => { requested.length = 0; (globalThis as { Image: unknown }).Image = FakeImage; });
  afterEach(() => { (globalThis as { Image: unknown }).Image = RealImage; });

  it("loads each file and calls back once per file that lands", async () => {
    let n = 0;
    await warmHeroAvatars([spec("walyn"), spec("wohan")], () => n++);
    expect(n).toBe(2);
    expect(requested.every((u) => u.startsWith("/heroes/baked/avatars/"))).toBe(true);
  });

  it("a file that fails is logged and not counted - and nothing else is loaded in its place", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const url = heroAvatarUrl(spec("darys"));
    failing.add(url);
    let n = 0;
    await warmHeroAvatars([spec("darys")], () => n++);
    expect(n).toBe(0);
    expect(requested).toEqual([url]);
    expect(err.mock.calls.some((c) => String(c[0]).includes(url))).toBe(true);
    err.mockRestore();
  });
});
