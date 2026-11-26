/**
 * The PC region's screen in the world map's rectangle: the same rectangle as the map and the
 * fight, taken from the map's own function, the whole-window screen's shares of it, and every pin
 * in every look clear of the chat's button, the bars and the menu. Live: tools/adventure_map/region_box.cjs.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { battlePortBox } from "../combat/battlePort";
import { pcMapRect } from "../pcLayout";
import { PORT_CHAT_BUTTON_R } from "../combat/battlePort";
import { isleBoxFrame, isleFrame, isleView, NELYCHBO_ISLE, regionBox, regionFree } from "./isleFrame";

const SIZES = [[1920, 1080], [1366, 768], [1280, 680], [2560, 1440]] as const;
const lib = (f: string) => readFileSync(resolve(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const focus = NELYCHBO_ISLE.focus;

/** Whatever a pin's look draws around its point at that window width, scaled (Adventure's `.pin`). */
function reach(W: number, look: "lock" | "cur" | "done", boss: boolean, k: number) {
  const small = W < 1600;
  const gem = boss ? (small ? 68 : 92) : look === "cur" ? (small ? 54 : 72) : small ? 44 : 58;
  const below = small ? 8 + 21 : 12 + 26;
  const top = -(gem + below) / 2;
  const half = gem * Math.SQRT1_2 + (small ? 2 : 3);
  const up = Math.min(top + gem / 2 - half, look === "done" ? top - (small ? 20 : 26) : Infinity);
  return { up: up * k, down: -top * k, side: Math.max(half, small ? 62 : 80) * k };
}

describe("one rectangle", () => {
  it.each(SIZES)("at %ix%i the region's box is the map's and the fight's", (W, H) => {
    const { rect } = regionBox(W, H);
    expect(rect).toEqual(pcMapRect(W, H));
    expect(rect).toEqual(battlePortBox(W, H));
  });
  it("Adventure draws its screen and Drop Info from that box, with no sum of its own", () => {
    const a = lib("Adventure.svelte");
    expect(a).toContain("const box = $derived(sharedMap ? regionBox(winW, winH) : null);");
    expect(a).toContain('class="regionwrap" class:inrect={!!box}');
    expect(a).toContain("style:left={box ? `${box.rect.left}px` : null}");
    expect(a).not.toContain("PC_MAP_INSETS.right");
  });
});

describe("the whole-window screen, scaled", () => {
  it.each(SIZES)("at %ix%i the menu keeps its share of the screen, inside the box", (W, H) => {
    const b = regionBox(W, H);
    expect(b.k).toBeCloseTo(Math.min((W - 220) / W, (H - 76) / H), 9);
    const today = W - isleFrame(W, H, focus).free - 0.03 * W;
    expect(b.menuW).toBeCloseTo(today * b.k, 6);
    const menuH = b.menuW * (2304 / 1728);
    expect(menuH + b.pad.top + b.pad.bottom, "fits the height").toBeLessThanOrEqual(b.rect.height);
    expect(b.menuW + 2 * b.pad.side).toBeLessThanOrEqual(b.rect.width);
  });
  it.each(SIZES)("at %ix%i the island is as close as on the whole window, its foot on the box's bottom: nothing past the map", (W, H) => {
    const { k, rect } = regionBox(W, H);
    const f = isleBoxFrame(W, H, focus);
    expect(f.mh / (isleFrame(W, H, focus).mh * k)).toBeGreaterThan(0.95);
    expect(f.mh / (isleFrame(W, H, focus).mh * k)).toBeLessThan(1.2);
    expect(f.top + f.mh).toBeCloseTo(rect.top + rect.height, 6);
    expect(f.left, "the map covers the box's left").toBeLessThanOrEqual(rect.left);
    expect(f.left + f.mw, "and its right").toBeGreaterThanOrEqual(rect.left + rect.width);
    expect(f.top, "and its top").toBeLessThanOrEqual(rect.top);
  });
  it.each(SIZES)("at %ix%i the pins stand about the box's middle", (W, H) => {
    const { rect } = regionBox(W, H);
    const f = isleBoxFrame(W, H, focus);
    const ys = NELYCHBO_ISLE.pins.map((p) => f.top + p.y * f.mh);
    const mid = (Math.min(...ys) + Math.max(...ys)) / 2;
    expect(Math.abs(mid - (rect.top + rect.height / 2)) / rect.height).toBeLessThan(0.15);
  });
  it("the team select's picture stays the whole window's", () => {
    expect(lib("Adventure.svelte")).toContain("{@const f = over && isleOver ? isleOver : isleBox}");
  });
});

describe("the camera", () => {
  it.each(SIZES)("at %ix%i lands on the pins' box to the pixel", (W, H) => {
    const f = isleBoxFrame(W, H, focus);
    const scale = Math.max(W / 4096, H / 2284);
    const map = { x: W / 2 - (4096 * scale) / 2, y: H / 2 - (2284 * scale) / 2, w: 4096 * scale, h: 2284 * scale };
    const v = isleView(f, map, W, H);
    expect((map.x - v.x) * v.zoom + W / 2).toBeCloseTo(f.left, 6);
    expect((map.y - v.y) * v.zoom + H / 2).toBeCloseTo(f.top, 6);
    expect(map.w * v.zoom).toBeCloseTo(f.mw, 6);
  });
  it.each(SIZES)("at %ix%i the focus is the middle of the space left of the menu", (W, H) => {
    const f = isleBoxFrame(W, H, focus);
    expect(f.left + focus * f.mw).toBeCloseTo(regionFree(W, H).cx, 6);
  });
});

describe("the pins", () => {
  it.each(SIZES)("at %ix%i none stands under the chat's button, the bars or the menu, in any look", (W, H) => {
    const { rect, k, menuW, pad } = regionBox(W, H);
    const f = isleBoxFrame(W, H, focus);
    const button = { right: rect.left + PORT_CHAT_BUTTON_R, top: H - 14 - 48 };
    const menuL = rect.left + rect.width - pad.side - menuW;
    NELYCHBO_ISLE.pins.forEach((p, i) => {
      const x = f.left + p.x * f.mw, y = f.top + p.y * f.mh;
      for (const look of ["lock", "cur", "done"] as const) {
        const r = reach(W, look, i === NELYCHBO_ISLE.pins.length - 1, k);
        const at = `pin ${i + 1}, ${look}`;
        expect(y + r.up, `${at} under the top bar`).toBeGreaterThanOrEqual(rect.top);
        expect(x - r.side, `${at} under the side menu`).toBeGreaterThanOrEqual(rect.left);
        expect(x + r.side, `${at} under the menu`).toBeLessThanOrEqual(menuL);
        expect(y + r.down <= button.top || x - r.side >= button.right, `${at} under the chat's button`).toBe(true);
      }
    });
  });
  it("the map's foot is on the box's bottom, so there is no blurred strip to draw", () => {
    expect(lib("Adventure.svelte")).not.toContain("isleext");
  });
});

describe("Drop Info", () => {
  it.each(SIZES)("at %ix%i stands in the box", (W, H) => {
    const { rect, dropW } = regionBox(W, H);
    expect(dropW).toBeLessThanOrEqual(rect.width);
    expect(dropW * (3040 / 2048)).toBeLessThanOrEqual(rect.height);
  });
});

describe("a region with no close-up", () => {
  it.each(SIZES)("at %ix%i is flown to the middle of the space left of the menu, inside the box", (W, H) => {
    const { rect, menuW, pad } = regionBox(W, H);
    const a = regionFree(W, H);
    expect(a.cx - a.w / 2).toBeCloseTo(rect.left, 6);
    expect(a.cx + a.w / 2).toBeCloseTo(rect.left + rect.width - menuW - pad.side, 6);
    expect(a.cy).toBeCloseTo(rect.top + rect.height / 2, 6);
  });
});
