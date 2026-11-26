/**
 * A spell icon's edge is one thing on every screen (the developer, 2026-11-01): the
 * kit's line, drawn by SpellIconArt alone, with the art right up to it. What it guards:
 * no file has a strip of its own along the edge the tile shows, no colour is laid on
 * the edge (the element's light was the blue strip on Waflen's first spell), and no
 * host draws a border or a radius of its own around the icon.
 */
import { render } from "@testing-library/svelte";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import SpellIconArt from "./SpellIconArt.svelte";
import { SPELL_ICON_FIT, spellIconBox } from "./spellIconFit";

const { decodePng } = createRequire(import.meta.url)(resolve(__dirname, "../../../tools/spell_icon_fit/measure.cjs"));
const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8").replace(/\r\n/g, "\n");
const css = (p: string) => read(p).split("<style>")[1] ?? "";

type Lum = (x: number, y: number) => number;

/**
 * Is a side of the tile a strip: a run of one bright line along most of that side?
 * Art that reaches the edge touches it here and there; a strip stands on nearly all of
 * it. Reads the two lines of pixels the tile's edge shows, over the file's lit square.
 */
export function stripSides(lum: Lum, size: number, cx: number, cy: number, side: number, lit = 28, share = 0.8): string[] {
  const x0 = Math.round(((cx - side / 2) / 100) * size), y0 = Math.round(((cy - side / 2) / 100) * size);
  const x1 = Math.min(size - 1, Math.round(((cx + side / 2) / 100) * size) - 1), y1 = Math.min(size - 1, Math.round(((cy + side / 2) / 100) * size) - 1);
  const lines: Record<string, Array<[number, number]>> = { left: [], right: [], top: [], bottom: [] };
  for (let y = y0; y <= y1; y++) { lines.left!.push([x0, y], [x0 + 1, y]); lines.right!.push([x1, y], [x1 - 1, y]); }
  for (let x = x0; x <= x1; x++) { lines.top!.push([x, y0], [x, y0 + 1]); lines.bottom!.push([x, y1], [x, y1 - 1]); }
  return Object.entries(lines).filter(([, pts]) => pts.filter(([x, y]) => lum(x, y) > lit).length / pts.length >= share).map(([k]) => k);
}

describe("the files", () => {
  let files: { key: string; lum: Lum; size: number }[];
  beforeAll(() => {
    files = Object.keys(SPELL_ICON_FIT).map((key) => {
      const { width, lum } = decodePng(readFileSync(resolve(__dirname, `../../public/skills/${key}.png`)));
      return { key, lum, size: width };
    });
  }, 60_000);

  it("all 60 are checked", () => {
    expect(files).toHaveLength(60);
  });

  it("no file shows a strip along an edge of its tile", () => {
    const found = files.flatMap((f) => {
      const [cx, cy, side] = SPELL_ICON_FIT[f.key]!;
      return stripSides(f.lum, f.size, cx, cy, side).map((s) => `${f.key} ${s}`);
    });
    expect(found).toEqual([]);
  });

  it("the check finds a strip: one painted down a real file's left edge", () => {
    const f = files.find((x) => x.key === "hero/quick-shot")!;
    const [cx, cy, side] = SPELL_ICON_FIT[f.key]!;
    const x0 = Math.round(((cx - side / 2) / 100) * f.size);
    const painted: Lum = (x, y) => (x <= x0 + 1 ? 120 : f.lum(x, y));
    expect(stripSides(painted, f.size, cx, cy, side)).toEqual(["left"]);
  });

  it("every file's art covers its tile: the floor is never seen past the picture", () => {
    for (const key of Object.keys(SPELL_ICON_FIT)) {
      const b = spellIconBox(`/skills/${key}.png`);
      expect(b.left, key).toBeLessThanOrEqual(0);
      expect(b.top, key).toBeLessThanOrEqual(0);
      expect(b.left + b.size, key).toBeGreaterThanOrEqual(100);
      expect(b.top + b.size, key).toBeGreaterThanOrEqual(100);
    }
  });
});

describe("SpellIconArt", () => {
  it("draws the kit's line and lays no colour on the edge", () => {
    const { container } = render(SpellIconArt, { props: { src: "/skills/hero/quick-shot.png?v=2" } });
    expect(container.querySelector(".line")).not.toBeNull();
    expect(container.querySelector(".rim")).toBeNull();
    const own = css("SpellIconArt.svelte");
    // one screen pixel on every side at any scale: a stroke that does not scale, on whole pixels (the developer, 2026-11-02)
    const rect = container.querySelector(".line rect")!;
    expect(rect.getAttribute("vector-effect")).toBe("non-scaling-stroke");
    expect(rect.getAttribute("shape-rendering")).toBe("crispEdges");
    expect(own).toMatch(/\.line rect \{[^}]*stroke: var\(--spell-line, var\(--obsidian-line\)\); stroke-width: 1px;/);
    expect(own).not.toMatch(/box-shadow/);
    // the art is clipped, the line is not: half of it lies outside the tile
    expect(own).toMatch(/\.floor \{[^}]*overflow: hidden/);
    expect(own).toMatch(/\.line \{[^}]*overflow: visible/);
    expect(own).not.toMatch(/\.sia \{[^}]*overflow: hidden/);
    expect(own).not.toMatch(/--el\b|cqmin/);
    expect(read("SpellIconArt.svelte").split("</script>")[0]).not.toMatch(/ELEMENT_GLOW|elementGlow/);
  });

  it("the Phaser side lays no colour on the edge either", () => {
    expect(read("spellIconCanvas.ts")).not.toMatch(/ELEMENT_GLOW|shadowColor|strokeRect/);
  });
});

describe("the hosts", () => {
  /** Every place the icon is drawn, and the class of the box that holds it. */
  const HOSTS: readonly [string, RegExp][] = [
    ["combat/PcBattleHud.svelte", /\.sk \.art \{([^}]*)\}/],
    ["equipment/PcHeroes.svelte", /\.pch-spellicon \{([^}]*)\}/],
    ["summon/PcSummonResult.svelte", /\.pcsr-spell \{([^}]*)\}/],
    ["SkillInfo.svelte", /\.siart \{([^}]*)\}/],
    ["UnitStats.svelte", /\.slot \.skill \{([^}]*)\}/],
  ];

  it.each(HOSTS)("%s holds it flush, with no border or radius of its own, and does not clip it", (file, rule) => {
    const body = css(file).match(rule)?.[1];
    expect(body, file).toBeDefined();
    expect(body).toMatch(/inset: 0;/);
    expect(body).not.toMatch(/border|radius|inset: [1-9]/);
    // half the icon's line lies outside the tile (SpellIconArt.svelte): a clip cuts it back to a smear
    expect(body).not.toMatch(/overflow: hidden/);
  });

  it("no one is missing from that list, and no one passes a colour", () => {
    const users = ["combat/PcBattleHud.svelte", "equipment/PcHeroes.svelte", "equipment/Heroes.svelte", "summon/PcSummonResult.svelte", "SkillInfo.svelte", "UnitStats.svelte"];
    for (const f of users) {
      for (const m of read(f).matchAll(/<SpellIconArt\b[^>]*>/g)) expect(m[0], f).not.toMatch(/element=|monster|\{element\}/);
    }
    // the fight in the box takes its tile from the same place, with no second line outside it
    const hud = css("combat/PcBattleHud.svelte");
    expect(hud).not.toMatch(/\.pcb\.port \.arc \.sk[^{]*\{[^}]*(?<!inset )0 0 0 [1-9]px/);
  });
});
