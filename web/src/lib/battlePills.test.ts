/**
 * The effect pills over a fighter start at the LEFT edge of its bar and
 * every further row does too (the developer's rule, 097e587,
 * 2026-07-29 - written for Sprite Lab's unitBar.ts and never carried over to
 * the battle, whose `.pills` stayed centred). "The left edge" is the bar's
 * top-left corner: `.barshape` is sheared, so its top edge starts right of
 * its box by half its height times the shear, plus its shift. jsdom lays
 * nothing out, so this reads the rules; measured live, pill and corner sit
 * within a pixel, ally and enemy.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(__dirname, "Battle.svelte"), "utf8");
const rule = (sel: string) => {
  const m = css.match(new RegExp(`\\n\\s*${sel.replace(/\./g, "\\.")} \\{([^}]*)\\}`));
  if (!m) throw new Error(`no ${sel} rule`);
  return m[1]!;
};

describe("effect pills (2026-10-05)", () => {
  it("fill the bar's width and start from its left", () => {
    const pills = rule(".pills");
    expect(pills).toMatch(/justify-content:\s*flex-start/);
    expect(pills).toMatch(/align-self:\s*stretch/);
    expect(pills).toMatch(/padding-left:\s*var\(--pills-lead\)/);
  });

  it("start at the bar's top-left corner: the lead is .barshape's own shear and shift", () => {
    const [, shear, shift] = rule(".barshape").match(/matrix\(1,\s*0,\s*(-?[\d.]+),\s*1,\s*(-?[\d.]+),\s*0\)/)!;
    const leads = [...css.matchAll(/--pills-lead:\s*calc\(var\(--barshape-h\) \/ 2 \* ([\d.]+) \+ ([\d.]+)px\)/g)];
    expect(leads, "--pills-lead, declared once").toHaveLength(1);
    const lead = leads[0];
    expect(Number(lead![1])).toBe(Math.abs(Number(shear)));
    expect(Number(lead![2])).toBe(Number(shift));
  });
});

describe("effect pill size (2026-10-05, the developer's variant A)", () => {
  const px = (re: RegExp, what: string) => {
    const m = css.match(re);
    if (!m) throw new Error(`no ${what}`);
    return Number(m[1]);
  };
  const hpH = px(/--hp-bar-h:\s*([\d.]+)px/, "--hp-bar-h");
  const atbH = px(/--atb-bar-h:\s*([\d.]+)px/, "--atb-bar-h");
  const borderW = px(/--barshape-border-w:\s*([\d.]+)px/, "--barshape-border-w");
  const barH = hpH + atbH + 2 * borderW; // --barshape-h
  const gap = px(/--pill-row-gap:\s*([\d.]+)px/, "--pill-row-gap");
  const [, shear, shift] = css.match(/matrix\(1,\s*0,\s*(-?[\d.]+),\s*1,\s*(-?[\d.]+),\s*0\)/)!;
  const lead = (barH / 2) * Math.abs(Number(shear)) + Number(shift);
  const perRow = (barW: number, pill: number) => Math.floor((barW - lead + gap) / (pill + gap));
  const PILLS_PER_ROW = px(/const PILLS_PER_ROW = (\d+);/, "PILLS_PER_ROW");
  const mobile = css.slice(css.indexOf("@media (max-width: 560px)"));

  it("a pill is as tall as the whole bar on a desktop, and its width follows its height", () => {
    expect(css).toMatch(/--pill-h:\s*var\(--barshape-h\)/);
    expect(rule(".pill")).toMatch(/min-width:\s*var\(--pill-h\)/);
    expect(rule(".pill")).toMatch(/height:\s*var\(--pill-h\)/);
  });

  it("PILLS_PER_ROW is what fits on the bar, on a desktop and on a phone", () => {
    const deskW = px(/\.barshape \{\s*width:\s*([\d.]+)px/, ".barshape width");
    const phoneW = Number(mobile.match(/\.barshape \{ width:\s*([\d.]+)px/)![1]);
    const phonePillDecl = mobile.match(/--pill-h:\s*([\d.]+)px/);
    expect(phonePillDecl, "a phone's own --pill-h").not.toBeNull();
    const phonePill = Number(phonePillDecl![1]);
    expect(perRow(deskW, barH)).toBe(PILLS_PER_ROW);
    expect(perRow(phoneW, phonePill)).toBe(PILLS_PER_ROW);
    expect(PILLS_PER_ROW).toBe(5);
  });
});
