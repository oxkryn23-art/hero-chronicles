/**
 * The tutorial on the PC layout's Heroes window (2026-10-19): the steps that
 * used to walk the phone's Heroes/Equipment pair walk this window instead, so
 * it registers the same target ids on its own controls. Which control carries
 * which id - and when it is ready - is what decides where the pointer goes;
 * a step whose last id this window never registers would be a step the player
 * can never finish on a PC.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TutTargetParam } from "../tutorial/targets";

/** Every element the window has made a tutorial target, with what it was given, kept current. */
const live = vi.hoisted(() => new Map<HTMLElement, unknown>());
vi.mock("../tutorial/targets", async (importOriginal) => {
  const real = await importOriginal<typeof import("../tutorial/targets")>();
  return {
    ...real,
    tutTarget: (node: HTMLElement, param: TutTargetParam) => {
      live.set(node, param);
      const action = real.tutTarget(node, param);
      return {
        update(next: TutTargetParam) { live.set(node, next); action.update(next); },
        destroy() { live.delete(node); action.destroy(); },
      };
    },
  };
});
vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));
vi.mock("../audio", () => ({ play: () => null }));

import PcHeroes from "./PcHeroes.svelte";
import { hideItemInfo } from "../itemInfo";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import type { AccountView } from "../api";

afterEach(() => hideItemInfo());

/** The elements registered as `id`, each with whether it is ready. */
function targets(id: string): Array<{ el: HTMLElement; ready: boolean }> {
  const out: Array<{ el: HTMLElement; ready: boolean }> = [];
  for (const [el, param] of live) {
    const list = (Array.isArray(param) ? param : [param]) as Array<string | { id: string; ready?: boolean } | null>;
    for (const t of list) {
      if (t === null || t === undefined) continue;
      if (typeof t === "string" ? t === id : t.id === id) out.push({ el, ready: typeof t === "string" ? true : t.ready ?? true });
    }
  }
  return out;
}
const readyOnes = (id: string) => targets(id).filter((t) => t.ready).map((t) => t.el);

const base = { atk: 100, def: 50, hp: 1000, spd: 100, critRate: 15, critDmg: 50, acc: 0, res: 15 };
const piece = (id: string, slot: string, requiredLevel = 1) => ({
  id, slot, rarity: "common", class: null, requiredLevel, level: 0, substats: [{ stat: "hp", percent: false, value: 10 }], itemId: null,
});
const hero = (instanceId: string, name: string, level: number) => ({
  instanceId, heroId: "flena", name, rarity: "common", element: "wind", class: "hunter", level, maxLevel: 20,
  skills: [{ id: "s1" }], unlockedSpells: 1, maxSpells: 3, stats: base, baseStats: base, equipped: {},
});
/** The equipment stretch: a hero who fought (level 5) after a fresh one, the granted ring, a ring too high to wear, boots. */
const account = {
  id: "me", gold: 800, defenseTeam: [], activeTeam: ["fought"], spellTiers: [{ requiredLevel: 5, goldCost: 800 }],
  heroes: [hero("fresh", "Fresh", 1), hero("fought", "Fought", 5)],
  gear: [piece("granted", "ring"), piece("tooHigh", "ring", 9), piece("boots1", "boots")],
} as unknown as AccountView;

const mount = (props: Record<string, unknown> = {}) =>
  render(PcHeroes, {
    props: {
      account, onClose: () => {}, onUnlockSpell: () => Promise.resolve(), onSetDefenseTeam: () => Promise.resolve(),
      onSetHeroFavorite: () => Promise.resolve(), onEquip: () => Promise.resolve(null), onUnequip: () => {}, onSell: () => {},
      ...props,
    },
  });
const tab = (c: HTMLElement, label: string) => [...c.querySelectorAll<HTMLElement>(".pc-tab, .pch-tab")].find((t) => t.textContent?.trim() === label)!;

describe("the tutorial's targets in the PC Heroes window", () => {
  it("the way out, the first hero, Favorite and the stats panel", async () => {
    const { container } = mount();
    await tick();
    expect(readyOnes("screen-close")).toHaveLength(1);
    const first = readyOnes("heroes-hero");
    expect(first).toHaveLength(1);
    expect(first[0]!.getAttribute("aria-label")).toBe("Fresh");
    expect(readyOnes("heroes-favorite")).toEqual([tab(container, "FAVORITE").parentElement]);
    // the panel itself while STATS is open - and nothing else is "the stats"
    expect(readyOnes("equip-stats")).toEqual([container.querySelector(".pch-statszone")]);
  });

  it("STATS stands in for the stats panel while another tab hides it", async () => {
    const { container } = mount();
    await tick();
    await fireEvent.click(tab(container, "INFO"));
    await tick();
    expect(container.querySelector(".pch-statszone")).toBeNull();
    expect(readyOnes("equip-stats")).toEqual([tab(container, "STATS")]);
  });

  it("the ring slot, and every ring in the bag the hero can wear - not boots, not a ring above their level", async () => {
    const { container } = mount();
    await tick();
    expect(readyOnes("equip-slot-ring")).toHaveLength(1);
    expect(readyOnes("equip-slot-ring")[0]!.getAttribute("aria-label")).toMatch(/^Ring/);
    const rings = targets("equip-gear-tile");
    expect(rings).toHaveLength(2);
    const label = (t: { el: HTMLElement }) => t.el.getAttribute("aria-label") ?? "";
    // the bag's names: the granted level-1 ring is ready, the level-9 one is not
    expect(rings.filter((t) => t.ready)).toHaveLength(1);
    expect(rings.every((t) => /ring/i.test(label(t)))).toBe(true);
    expect(targets("equip-gear-tile").some((t) => /boots/i.test(label(t)))).toBe(false);
    void container;
  });

  it("the skill path: a hero who can unlock, SKILL, the locked slot, YES", async () => {
    const { container } = mount();
    await tick();
    // only the hero who reached the 2nd spell's level
    expect(readyOnes("heroes-hero-skill").map((e) => e.getAttribute("aria-label"))).toEqual(["Fought"]);
    // the selected hero cannot unlock: SKILL is not the next thing to press
    expect(readyOnes("heroes-skill")).toEqual([]);
    await fireEvent.click(readyOnes("heroes-hero-skill")[0]!);
    await tick();
    expect(readyOnes("heroes-skill")).toEqual([tab(container, "SKILL")]);
    await fireEvent.click(tab(container, "SKILL"));
    await tick();
    expect(readyOnes("heroes-skill")).toEqual([]);
    const slot = readyOnes("heroes-spell-unlock");
    expect(slot).toHaveLength(1);
    await fireEvent.click(slot[0]!);
    await tick();
    expect(readyOnes("heroes-unlock-confirm")).toHaveLength(1);
  });
});

// The whole stretch of the tutorial that happens in the Heroes window: every
// step that ends on a control inside it must find that control here, unless
// it passes on its own on the PC layout (`skipOnPc`).
describe("every step the PC Heroes window has to finish", () => {
  const steps = DEFAULT_CONFIG.tutorial.steps;
  const source = ["PcHeroes.svelte", "../ItemInfo.svelte"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
  const inWindow = steps.filter((s) => s.kind === "point" && s.targets?.some((t) => t.id === "nav-character") && s.targets.at(-1)?.id !== "nav-character");

  it("is the Heroes stretch", () => {
    expect(inWindow.map((s) => s.id)).toEqual(["pick-hero", "favorite-hero", "pick-hero-again", "open-equipment", "hero-stats", "equip-ring", "unlock-skill"]);
  });

  it("ends on a control the window registers, or passes on its own there", () => {
    for (const s of inWindow) {
      const last = s.targets!.at(-1)!.id;
      if (s.skipOnPc) continue;
      expect(source.includes(`"${last}"`), `${s.id} ends on ${last}`).toBe(true);
    }
  });
});
