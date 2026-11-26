/**
 * The spell window shows the name, reach and cooldown, the effect line and
 * the lore line - and nothing for what a spell does not have.
 */

import { render } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import SkillInfo from "./SkillInfo.svelte";
import type { SkillRef } from "./api";

const shovel: SkillRef = {
  id: "gravedigger.shovel-swing", name: "Shovel Swing", cooldown: 0, targetType: "enemy-single", damageMultiplier: 100,
  effects: [{ type: "dot-poison", duration: 3, value: 7.5, chance: 15, apply: "primary-target" }],
};

describe("SkillInfo", () => {
  it("shows the four lines of a monster's spell, with its icon", () => {
    const { container } = render(SkillInfo, { props: { skill: shovel } });
    const t = container.textContent ?? "";
    expect(t).toContain("Shovel Swing");
    expect(t).toContain("Single target · No cooldown");
    expect(t).toContain("Small chance to poison");
    expect(t).toContain("Basic swing by an expert.");
    expect(container.querySelector(".siicon .art")?.getAttribute("src")).toBe("/skills/gravedigger/shovel-swing.png?v=2");
  });

  it("drops the effect line for a spell with none", () => {
    const { container } = render(SkillInfo, {
      props: { skill: { id: "flena.quick-shot", name: "Quick Shot", cooldown: 2, targetType: "all-enemies", damageMultiplier: 90 } },
    });
    expect(container.querySelector(".sieffect")).toBeNull();
    expect(container.textContent).toContain("AoE · Cooldown 2 turns");
    expect(container.textContent).toContain("A fast arrow, drawn and loosed in one breath.");
  });

  it("fills the square of a spell without art with its socket, never leaves it empty", () => {
    // an id no icon exists for: the square stays, glow and no art
    const { container } = render(SkillInfo, {
      props: { skill: { id: "nobody.no-art", name: "No Art", cooldown: 0, targetType: "enemy-single" } },
    });
    expect(container.querySelector(".siicon .sia .line")).not.toBeNull();
    expect(container.querySelector(".siicon .sia .art")).toBeNull();
  });

  it("is a tooltip with no button of its own: UnitStats opens and closes it", () => {
    const { container } = render(SkillInfo, { props: { skill: shovel } });
    expect(container.querySelector("button")).toBeNull();
    expect(container.querySelector("[role=tooltip]")).not.toBeNull();
  });
});

describe("the spell window drawn in place on Heroes", () => {
  it("has no frame and no black behind it - only the popup keeps the big frame", async () => {
    // jsdom does not compute pseudo-elements, so the rule is read off the component
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(__dirname, "SkillInfo.svelte"), "utf8");
    expect(src).toMatch(/\.skillinfo\.inline::before, \.skillinfo\.inline::after \{ content: none; \}/);
    expect(src).toMatch(/\.skillinfo::after \{[^}]*time-best-box\.png/);
    const heroes = readFileSync(resolve(__dirname, "equipment/Heroes.svelte"), "utf8");
    expect(heroes).toMatch(/<SkillInfo skill=\{spell\} inline /);
  });

  it("draws no icon square of its own - the screen's gold slot holds the icon", () => {
    const { container } = render(SkillInfo, { props: { skill: shovel, inline: true } });
    expect(container.querySelector(".siicon")).toBeNull();
    expect(container.querySelector(".sia")).toBeNull();
    expect(container.textContent).toContain("Shovel Swing");
    expect(container.textContent).toContain("Basic swing by an expert.");
  });
});
