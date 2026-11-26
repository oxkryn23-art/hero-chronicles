import { render, fireEvent, screen } from "@testing-library/svelte";
import { describe, it, expect, vi } from "vitest";
import BattlePrep from "./BattlePrep.svelte";

// The stand-in returns a string made of the spec it was asked for, which is
// what the tests below read back: which head, which seed, which aura.
const warmed: { seedId: string; element: string | null; avatarUrl: string }[] = [];
vi.mock("./ui/heroAvatar", () => ({
  warmHeroAvatars: async (specs: typeof warmed) => { warmed.push(...specs); },
  heroAvatarUrl: (s: { seedId: string; element: string | null; avatarUrl: string }) =>
    `painted:${s.seedId}:${s.element}:${s.avatarUrl}`,
}));
import type { AccountView, DungeonView } from "./api";
import { ELEMENTAL_VARIANTS } from "../../../src/game/variants";
import { BAKED_REV } from "./bakedRev";

const hero = { instanceId: "h1", heroId: "knight", name: "Knight", rarity: "epic", element: "water",
  level: 5, maxLevel: 20, unlockedSpells: 1, maxSpells: 3, equipped: {},
  stats: { hp: 12000, atk: 800, def: 600, spd: 95 }, skills: [{ id: "s", name: "Slash" }] };
// Exactly the normal start's 6 energy: enough, with nothing to spare.
const account = { activeTeam: ["h1"], heroes: [hero], energy: 6 } as unknown as AccountView;
const goblin = { heroId: "goblin", level: 3, name: "Goblin", element: "wind", stats: { hp: 8000, atk: 650, def: 450, spd: 99 }, skills: [] };
const dungeon: DungeonView = {
  id: "nelychbo-1", name: "Forest I", energyCost: 6, hardEnergyCost: 8,
  // two identical goblins — regression for the each-key crash (was keyed on heroId+level → duplicate)
  enemies: [goblin, { ...goblin }],
};
const noop = () => {};

describe("BattlePrep", () => {
  it("shows the enemy squares + a Start Battle that fires onStartBattle", async () => {
    let started: string | null = null;
    render(BattlePrep, { props: { account, dungeon, onStartBattle: (id: string) => (started = id), onToggleTeam: noop, onCancel: noop } });
    // enemy hit areas over the painted frames (regression: two identical
    // goblins must not crash the keyed each)
    expect(screen.getAllByTitle("View Goblin").length).toBe(2);
    await fireEvent.click(screen.getByRole("button", { name: /Start Battle/ }));
    expect(started).toBe("nelychbo-1");
  });

  it("tapping an enemy opens its stat popup", async () => {
    render(BattlePrep, { props: { account, dungeon, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    await fireEvent.click(screen.getAllByTitle("View Goblin")[0]);
    expect(screen.getByText("8000")).toBeTruthy(); // enemy HP in the popup
    expect(screen.getByRole("button", { name: "OK" })).toBeTruthy();
  });

  it("lists favourites first, and leaves everyone else in the account's own order", () => {
    // The roster is a plain partition of account.heroes, so this asserts the
    // ORDER, not just that the favourite appears somewhere.
    const roster = [
      { ...hero, instanceId: "a", name: "Alpha" },
      { ...hero, instanceId: "b", name: "Bravo" },
      { ...hero, instanceId: "c", name: "Charlie", favorite: true },
      { ...hero, instanceId: "d", name: "Delta" },
      { ...hero, instanceId: "e", name: "Echo", favorite: true },
    ];
    const acc = { activeTeam: [], heroes: roster } as unknown as AccountView;
    const { container } = render(BattlePrep, { props: { account: acc, dungeon, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    const titles = [...container.querySelectorAll(".sq.roster")]
      .map((el) => el.getAttribute("title"))
      .filter((t) => t);
    expect(titles).toEqual(["Charlie", "Echo", "Alpha", "Bravo", "Delta"]);
  });

  it("with no favourites at all, the order is untouched", () => {
    // The migration case: an account whose heroes carry no `favorite` field.
    const { container } = render(BattlePrep, { props: { account, dungeon, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    const titles = [...container.querySelectorAll(".sq.roster")]
      .map((el) => el.getAttribute("title"))
      .filter((t) => t);
    expect(titles).toEqual(["Knight"]);
  });

  it("roster tap toggles the hero in/out of the team", async () => {
    const toggles: string[] = [];
    render(BattlePrep, { props: { account, dungeon, onStartBattle: noop, onToggleTeam: (id: string) => toggles.push(id), onCancel: noop } });
    // the team may now be emptied fully (no min-1 rule) → removing the last hero fires
    await fireEvent.click(screen.getAllByTitle("Knight")[0]);
    expect(toggles).toEqual(["h1"]);
  });
});

// Short of energy, Start Battle is LOCKED (lib/ui/lockHint.ts): greyed, the
// reason on hover, and the press asks nothing of the server - never the
// NOT_ENOUGH_ENERGY red toast (2026-10-19). The numbers are this file's own
// (6 normal, 8 hard), so the reason can only come from the dungeon in props.
describe("BattlePrep's Start Battle without the energy", () => {
  const startBtn = () => screen.getByRole("button", { name: /Start Battle/ });

  it("one energy short of a normal start: locked with the reason, and the press starts nothing", async () => {
    const onStartBattle = vi.fn();
    render(BattlePrep, { props: { account: { ...account, energy: 5 }, dungeon, onStartBattle, onToggleTeam: noop, onCancel: noop } });
    expect(startBtn().classList.contains("is-locked")).toBe(true);
    expect(startBtn().dataset.lockReason).toBe("Needs 6 energy (you have 5)");
    await fireEvent.click(startBtn());
    expect(onStartBattle).not.toHaveBeenCalled();
  });

  it("a hard start asks the hard price", async () => {
    const onStartBattle = vi.fn();
    render(BattlePrep, { props: { account: { ...account, energy: 7 }, dungeon, difficulty: "hard", onStartBattle, onToggleTeam: noop, onCancel: noop } });
    expect(startBtn().dataset.lockReason).toBe("Needs 8 energy (you have 7)");
    await fireEvent.click(startBtn());
    expect(onStartBattle).not.toHaveBeenCalled();
  });

  it("with the energy it is not locked", () => {
    render(BattlePrep, { props: { account: { ...account, energy: 8 }, dungeon, difficulty: "hard", onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    expect(startBtn().classList.contains("is-locked")).toBe(false);
    expect(startBtn().dataset.lockReason).toBeUndefined();
  });
});

describe("BattlePrep draws your heroes as their head avatar", () => {
  const firekik = { ...hero, instanceId: "f1", heroId: "feekfire", name: "Firekik", element: "fire" };
  const acc = { activeTeam: ["f1", "h1"], heroes: [firekik, hero] } as unknown as AccountView;

  it("a variant in the team and in the roster: its base's head, its own seed, its element's aura", () => {
    const { container } = render(BattlePrep, { props: { account: acc, dungeon, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    const src = (sel: string) => (container.querySelector(sel) as HTMLImageElement | null)?.getAttribute("src");
    const want = /^painted:feekfire:fire:\/heroes\/avatars\/feekin\.png\?v=\d+$/;
    expect(src('.sq[title="Remove Firekik"] .portrait')).toMatch(want);
    expect(src('.sq.roster[title="Firekik"] .portrait')).toMatch(want);
    expect(warmed.some((w) => w.seedId === "feekfire" && w.element === "fire")).toBe(true);
  });

  it("a monster in the roster draws its own baked avatar - there are no portraits left", () => {
    const bones = { ...hero, instanceId: "s1", heroId: "skeleton", name: "Bones", element: "dark" };
    const withBones = { activeTeam: [], heroes: [bones] } as unknown as AccountView;
    const { container } = render(BattlePrep, { props: { account: withBones, dungeon, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    expect(container.querySelector('.sq.roster[title="Bones"] img.portrait')?.getAttribute("src"))
      .toBe(`/heroes/baked/monsters/skeleton/176.png?v=${BAKED_REV}`);
  });
});

describe("BattlePrep draws the enemies as the monsters' baked head avatars (2026-10-03)", () => {
  // ORIGIN: a `monsters/<id>/<size>` path under the baked folder, with the
  // bake's own revision, is what bakedArt.ts's bakedMonsterAvatarUrl makes and
  // nothing else - not the old /heroes/portraits/<id>.jpg crop.
  const baked = (id: string, size: number) => `/heroes/baked/monsters/${id}/${size}.png?v=${BAKED_REV}`;
  const witch = { heroId: "witch", level: 2, name: "Witch", element: "dark", heroClass: "mage", stats: { hp: 1, atk: 1, def: 1, spd: 1 }, skills: [] };
  const digger = { ...witch, heroId: "gravedigger", name: "Grave Digger", element: "dark", heroClass: "warrior" };
  const stage = { ...dungeon, enemies: [digger, witch] } as unknown as DungeonView;

  it("four squares at the team-select size: the fight's first wave, and nothing where it has nobody", () => {
    const { container } = render(BattlePrep, { props: { account, dungeon: stage, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    const src = (title: string) => container.querySelector(`.sq[title="${title}"] img.portrait`)?.getAttribute("src");
    expect(src("View Grave Digger")).toBe(baked("gravedigger", 176));
    expect(src("View Witch")).toBe(baked("witch", 176));
    const foes = [...container.querySelectorAll('.sq[title^="View "] img.portrait')].map((i) => i.getAttribute("src"));
    expect(foes).toEqual([baked("gravedigger", 176), baked("witch", 176)]);
    // squares 3 and 4: an empty cell - no filler monster the fight does not field (until 2026-10-18)
    const foeCells = [...container.querySelectorAll(".sq:not(.roster)")].slice(4);
    expect(foeCells).toHaveLength(4);
    for (const cell of foeCells.slice(2)) {
      expect(cell.hasAttribute("disabled")).toBe(true);
      expect(cell.querySelector("img, .portrait")).toBeNull();
    }
  });

  it("the boss square is the fight's own boss (dungeon.boss), baked at the boss size; no boss, no boss square", () => {
    // a banshee: no fight has her as its boss, so only the prop could have put her there
    const banshee = { ...witch, heroId: "banshee", name: "Banshee", level: 9 } as unknown as DungeonView["boss"];
    const { container } = render(BattlePrep, { props: { account, dungeon: { ...stage, boss: banshee }, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    const sq = container.querySelector('.sq.boss[title="View Banshee"]');
    expect(sq?.querySelector("img.portrait")?.getAttribute("src")).toBe(baked("banshee", 435));
    expect(container.querySelector('.sq[title="View Grave Digger"]'), "the boss window shows no first wave").toBeNull();
    const plain = render(BattlePrep, { props: { account, dungeon: { ...stage, boss: null }, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    expect(plain.container.querySelector(".sq.boss")).toBeNull();
  });

  it("an enemy square shows a spinner until its file has loaded, then the picture", async () => {
    const { container } = render(BattlePrep, { props: { account, dungeon: stage, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    const sq = container.querySelector('.sq[title="View Witch"]')!;
    const img = sq.querySelector("img.portrait") as HTMLImageElement;
    expect(img.classList.contains("loading")).toBe(true);
    expect(sq.querySelector(".portrait.pending .spin")).not.toBeNull();
    await fireEvent.load(img);
    expect(sq.querySelector(".portrait.pending")).toBeNull();
  });
});

describe("BattlePrep loads only what it can show", () => {
  // 40 different heroes: the roster holds 30 and shows 13 at a time, and two
  // of the team sit past everything the roster window reaches.
  const ids = ELEMENTAL_VARIANTS.slice(0, 40).map((v) => v.id);
  const many = ids.map((heroId, i) => ({ ...hero, instanceId: `m${i}`, heroId, name: `Hero ${i}`, element: "fire" }));
  const acc = { activeTeam: ["m2", "m35", "m39"], heroes: many } as unknown as AccountView;

  it("asks for the team and the roster window on screen and the next one - not the whole account", async () => {
    warmed.length = 0;
    render(BattlePrep, { props: { account: acc, dungeon, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    await new Promise((r) => setTimeout(r, 0));
    const want = new Set([ids[2], ids[35], ids[39], ...ids.slice(0, 26)]);
    expect(new Set(warmed.map((w) => w.seedId))).toEqual(want);
  });
});

describe("BattlePrep shows a spinner until a baked avatar has loaded - never another picture", () => {
  const firekik = { ...hero, instanceId: "f1", heroId: "feekfire", name: "Firekik", element: "fire" };
  const acc = { activeTeam: ["f1"], heroes: [firekik] } as unknown as AccountView;
  it("spinner over a hidden image, then the image", async () => {
    const { container } = render(BattlePrep, { props: { account: acc, dungeon, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    const sq = container.querySelector('.sq[title="Remove Firekik"]')!;
    const img = sq.querySelector("img.portrait") as HTMLImageElement;
    expect(img.classList.contains("loading")).toBe(true);
    expect(sq.querySelector(".portrait.pending .spin")).not.toBeNull();
    await fireEvent.load(img);
    expect(img.classList.contains("loading")).toBe(false);
    expect(sq.querySelector(".portrait.pending")).toBeNull();
  });
});
