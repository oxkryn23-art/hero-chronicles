/**
 * A spell's tile: nothing lies behind the art but the file's own black, the art is
 * blown up to the file's lit square, and a tile that cannot be pressed is grey. Its
 * edge has a test of its own (spellIconEdges.test.ts).
 */
import { render } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import SpellIconArt from "./SpellIconArt.svelte";
import SkillInfo from "./SkillInfo.svelte";
import { spellIconBox } from "./spellIconFit";

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");
const root = (c: HTMLElement) => c.querySelector(".sia") as HTMLElement;

describe("SpellIconArt", () => {
  it("draws the file it is given", () => {
    const { container } = render(SpellIconArt, { props: { src: "/skills/lich/soul-bolt.png" } });
    expect(container.querySelector(".art")?.getAttribute("src")).toBe("/skills/lich/soul-bolt.png");
  });

  it("marks a tile that cannot be pressed now", () => {
    expect(root(render(SpellIconArt, { props: { src: "/a.png" } }).container).classList.contains("dim")).toBe(false);
    expect(root(render(SpellIconArt, { props: { src: "/a.png", dim: true } }).container).classList.contains("dim")).toBe(true);
  });

  it("is still filled with no icon of its own", () => {
    const { container } = render(SpellIconArt, { props: { src: null } });
    expect(container.querySelector(".art")).toBeNull();
    expect(container.querySelector(".line")).not.toBeNull();
  });

  // the washed-out light elements of the old look came from these two
  it("has no blend over the art and no colour behind it", () => {
    const css = read("SpellIconArt.svelte").split("<style>")[1]!;
    expect(css).not.toMatch(/mix-blend-mode/);
    // the black floor is the art's own box since the line went outside it (2026-11-02)
    expect(css).toMatch(/\.floor \{[^}]*background: #000;/);
    expect(read("spellIconCanvas.ts")).not.toMatch(/globalCompositeOperation/);
  });

  // the developer, 2026-11-01: no rim between the icon and the frame
  it("fills its box, with the art blown up to the file's lit square", () => {
    const css = read("SpellIconArt.svelte").split("<style>")[1]!;
    expect(css).toMatch(/\.sia \{[^}]*inset: 0;/);
    expect(css).not.toMatch(/padding/);
    const { container } = render(SpellIconArt, { props: { src: "/skills/lich/soul-bolt.png?v=2" } });
    const art = container.querySelector(".art") as HTMLElement;
    const box = spellIconBox("/skills/lich/soul-bolt.png");
    expect(parseFloat(art.style.width)).toBeCloseTo(box.size, 3);
    expect(parseFloat(art.style.left)).toBeCloseTo(box.left, 3);
    expect(parseFloat(art.style.top)).toBeCloseTo(box.top, 3);
    expect(box.size).toBeGreaterThan(120); // the file's art is under 80 % of it
  });

  it("is drawn by the Phaser side from the same box", () => {
    expect(read("spellIconCanvas.ts")).toMatch(/spellIconBox\(icon\.src\)/);
  });
});

describe("the spell window", () => {
  it("draws the spell's own icon", () => {
    const { container } = render(SkillInfo, {
      props: { skill: { id: "gravedigger.shovel-swing", name: "Shovel Swing", cooldown: 0, targetType: "enemy-single" } as never },
    });
    expect(root(container).querySelector(".art")?.getAttribute("src")).toContain("/skills/gravedigger/shovel-swing.png");
  });
});
