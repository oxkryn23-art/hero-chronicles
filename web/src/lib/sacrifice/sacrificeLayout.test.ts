/**
 * The SACRIFICE HALL's rules.
 *
 * Repointed from SacrificeScene.test.ts when the screen moved from Phaser to
 * DOM (2026-09-18). That file mocked `openConfirm` and drove the scene class;
 * the invariant it existed for is unchanged and is pinned here instead, in the
 * layer that actually owns it.
 *
 * THE INVARIANT: SACRIFICE ALL / SELL ALL confirm a SELECTION, and open ONE
 * window for the whole selection — never one per hero. That property lives in
 * the CALLER, precisely so it cannot be lost by an edit to the shared confirm
 * window, which only ever renders strings and knows nothing about ids.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  defaultTargetId, isLocked, lockLabel, rosterHeroes, confirmBody, confirmNote,
  quoteLabel, fmt, sacrificeHeroes, type SacrificeHero,
  MAX_FODDER, toggleFodder, sellConfirmBody, xpBar,
} from "./sacrificeLayout";
import { confirmBodyParts } from "../ui/confirmBody";

// From the repo, not from import.meta.url: vitest does not hand this file a
// file:// URL (same note as auraPipeline.test.ts).
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

const hero = (over: Partial<SacrificeHero> = {}): SacrificeHero =>
  ({ instanceId: "h1", heroId: "lena", name: "Aqua", level: 5, maxLevel: 30, rarity: "epic", ...over });

const HEROES: SacrificeHero[] = [
  hero({ instanceId: "h1", name: "Aqua", level: 5 }),
  hero({ instanceId: "h2", name: "Lena", level: 3 }),
  hero({ instanceId: "h3", name: "Witch", level: 2 }),
  hero({ instanceId: "h4", name: "Ryass", level: 1 }),
];

describe("the confirmation names the whole batch", () => {
  it("counts the heroes, then lists three and a remainder", () => {
    const body = confirmBody(["Aqua", "Lena", "Witch", "Ryass"]);
    expect(body).toContain("4 heroes will be permanently destroyed.");
    expect(body).toContain("Aqua, Lena, Witch +1 more");
  });

  it("does not pluralise one hero, and lists it in full", () => {
    const body = confirmBody(["Lena"]);
    expect(body).toContain("1 hero will be permanently destroyed.");
    expect(body).toContain("Lena");
    expect(body).not.toContain("more");
  });

  it("lists three in full, with no remainder", () => {
    expect(confirmBody(["Aqua", "Lena", "Witch"])).toContain("Aqua, Lena, Witch");
    expect(confirmBody(["Aqua", "Lena", "Witch"])).not.toContain("more");
  });

  it("says the reward is still being worked out only while it is, and only for a batch", () => {
    expect(confirmNote(null, 2)).toBe("Calculating reward…");
    expect(confirmNote(500, 2)).toBeUndefined();
    // One hero quotes fast enough that the note would only flicker.
    expect(confirmNote(null, 1)).toBeUndefined();
  });
});

describe("the window opens ONE confirm for the whole selection", () => {
  it("renders it from the pending confirmation, not per id", () => {
    // The scene's version was `askConfirm(kind, ids)` -> exactly one
    // openConfirm call. Here it is one `{#if confirm}` block fed a summary of
    // every id, which is the same invariant in a renderer that cannot loop.
    const window = read("src/lib/sacrifice/Sacrifice.svelte");
    expect(window.match(/<Confirm/g) ?? []).toHaveLength(1);
    expect(window).toMatch(/\{#if confirm\}/);
    // a sacrifice names the batch; a sale says what it pays (sellConfirmBody)
    expect(window).toMatch(/body=\{confirm\.kind === "sell" \? sellConfirmBody\(quotedGold\) : confirmBody\(confirmNames\)\}/);
    // and the batch actions hand it the WHOLE selection
    expect(window).toMatch(/askConfirm\("sacrifice", \[\.\.\.selected\]\)/);
    expect(window).toMatch(/askConfirm\("sell", \[\.\.\.selected\]\)/);
  });

  it("confirms nothing when nothing is selected", () => {
    const window = read("src/lib/sacrifice/Sacrifice.svelte");
    const fn = window.match(/function askConfirm\([\s\S]*?\n  \}/);
    expect(fn, "askConfirm").not.toBeNull();
    expect(fn![0]).toMatch(/if \(!ids\.length\) return;/);
  });

  it("sends a sacrifice to onSacrifice and a sale to onSell, with every id", () => {
    const window = read("src/lib/sacrifice/Sacrifice.svelte");
    const fn = window.match(/function runConfirm\(\) \{[\s\S]*?\n  \}/);
    expect(fn, "runConfirm").not.toBeNull();
    const body = fn![0];
    expect(body).toMatch(/onSacrifice\(targetId!, pending\.ids\)/);
    expect(body).toMatch(/onSell\(pending\.ids\)/);
    // The window closes BEFORE the action fires, so a handler that re-renders
    // can never race a confirmation that is still up. (Matched as a sequence,
    // not by index: a MISSING close reads as index -1, which compares smaller.)
    expect(body).toMatch(/confirm = null;[\s\S]*onSacrifice\(/);
    // and the selection is spent
    expect(body).toMatch(/selected = \[\];/);
  });
});

describe("the XP target", () => {
  it("is the highest hero that can still GAIN xp", () => {
    // Picking the plain highest was wrong: on a developed account that hero is
    // usually AT maxLevel, which fusion.ts rejects outright, so the screen
    // opened pre-loaded with an action that always failed.
    const heroes = [
      hero({ instanceId: "capped", level: 40, maxLevel: 40 }),
      hero({ instanceId: "growable", level: 30, maxLevel: 40 }),
      hero({ instanceId: "low", level: 5, maxLevel: 40 }),
    ];
    expect(defaultTargetId(heroes)).toBe("growable");
  });

  it("falls back to the plain highest only when every hero is capped", () => {
    const heroes = [
      hero({ instanceId: "a", level: 40, maxLevel: 40 }),
      hero({ instanceId: "b", level: 20, maxLevel: 20 }),
    ];
    expect(defaultTargetId(heroes)).toBe("a");
    expect(defaultTargetId([])).toBeNull();
  });

  it("can never feed itself", () => {
    expect(rosterHeroes(HEROES, "h2").map((h) => h.instanceId)).toEqual(["h1", "h3", "h4"]);
    expect(rosterHeroes(HEROES, null)).toHaveLength(4);
  });
});

describe("a fielded hero", () => {
  it("is locked by EITHER team, the same rule the server enforces", () => {
    // fusion.ts and heroSell.ts both reject a hero on either team, so the
    // client must not offer what the server will refuse.
    const server = read("../src/game/fusion.ts") + read("../src/game/heroSell.ts");
    expect(server).toMatch(/activeTeam/);
    expect(server).toMatch(/defenseTeam/);

    expect(isLocked(hero({ onActiveTeam: true }))).toBe(true);
    expect(isLocked(hero({ onDefenseTeam: true }))).toBe(true);
    expect(isLocked(hero({ onActiveTeam: true, onDefenseTeam: true }))).toBe(true);
    expect(isLocked(hero())).toBe(false);
  });

  it("says WHICH team is holding it — three different things to go and fix", () => {
    expect(lockLabel(hero({ onActiveTeam: true }))).toBe("ACTIVE TEAM");
    expect(lockLabel(hero({ onDefenseTeam: true }))).toBe("DEFENSE TEAM");
    expect(lockLabel(hero({ onActiveTeam: true, onDefenseTeam: true }))).toBe("BOTH TEAMS");
  });

  // The guild war has its own defense team, and the server refuses a hero on
  // it as well (fusion.ts / heroSell.ts read guildDefenseTeam too).
  it("is locked by the guild defense team as the defense team", () => {
    const server = read("../src/game/fusion.ts") + read("../src/game/heroSell.ts");
    expect(server.match(/guildDefenseTeam/g)?.length).toBe(2);
    const [onlyGuild, free] = sacrificeHeroes({
      heroes: [
        { instanceId: "g1", heroId: "flena", name: "Flena", level: 1 },
        { instanceId: "f1", heroId: "flena", name: "Flena", level: 1 },
      ],
      activeTeam: [], defenseTeam: [], guildDefenseTeam: ["g1"],
    });
    expect(onlyGuild!.onDefenseTeam).toBe(true);
    expect(isLocked(onlyGuild!)).toBe(true);
    expect(lockLabel(onlyGuild!)).toBe("DEFENSE TEAM");
    expect(isLocked(free!)).toBe(false);
  });
});

describe("a quote", () => {
  it("is a dash with nothing selected, and an ellipsis until the server answers", () => {
    expect(quoteLabel(null, 0, "XP")).toBe("—");
    expect(quoteLabel(null, 3, "XP")).toBe("…");
    expect(quoteLabel(null, 3, "gold")).toBe("…");
  });

  it("is the server's own number, grouped, once it arrives", () => {
    expect(quoteLabel(12500, 3, "XP")).toBe("+12,500 XP");
    expect(quoteLabel(0, 1, "gold")).toBe("+0 gold");
    expect(fmt(1234567)).toBe("1,234,567");
  });

  it("is never computed here", () => {
    // This screen's whole economy rule: no formula, anywhere on the client.
    const layout = read("src/lib/sacrifice/sacrificeLayout.ts");
    const window = read("src/lib/sacrifice/Sacrifice.svelte");
    for (const src of [layout, window]) {
      expect(src).not.toMatch(/xpFor|goldFor|xpPerLevel \*|rarityXp/);
    }
    // the receiver rides along: the server projects where IT ends up
    expect(window).toMatch(/onQuoteSacrifice\(ids, tid\)/);
    expect(window).toMatch(/onQuoteSell\(ids\)/);
  });

  it("drops a late answer that belongs to an older selection", () => {
    const window = read("src/lib/sacrifice/Sacrifice.svelte");
    const fn = window.match(/function refreshQuotes\(\) \{[\s\S]*?\n  \}/);
    expect(fn, "refreshQuotes").not.toBeNull();
    const body = fn![0];
    // Both quotes are dropped first, so a stale number is never shown beside a
    // changed selection...
    expect(body).toMatch(/quotedXp = null;[\s\S]*onQuoteSacrifice\(/);
    // ...and an answer for an older selection is ignored.
    expect(body).toMatch(/const seq = \+\+quoteSeq;/);
    expect(body.match(/if \(seq === quoteSeq\)/g) ?? []).toHaveLength(2);
  });
});

describe("the heroes this screen draws carry their head avatar", () => {
  // Until 2026-09-30 the rows were built with a portrait only, so every tile
  // in the hall showed the old .jpg - a variant's as its base's, uncoloured -
  // while the Heroes screen next door showed the avatar.
  const account = {
    heroes: [
      { instanceId: "a", heroId: "feekfire", name: "Firekik", level: 20, element: "fire" },
      { instanceId: "b", heroId: "skeleton", name: "Skeleton", level: 1, element: "dark" },
    ],
    activeTeam: ["a"],
  };

  it("a variant gets its base's head render and mask, seeded by its OWN id", () => {
    const [firekik] = sacrificeHeroes(account);
    expect(firekik!.heroId).toBe("feekfire");
    // only heroArt.ts's avatarOf makes this url: the avatars folder, the base's
    // file, and the revision that busts the cache
    expect(firekik!.avatarUrl).toMatch(/^\/heroes\/avatars\/feekin\.png\?v=\d+$/);
    expect(firekik!.avatarMaskUrl).toMatch(/^\/heroes\/avatars\/feekin_mask\.png\?v=\d+$/);
    expect(firekik!.onActiveTeam).toBe(true);
  });

  // Its old .jpg portrait is gone (2026-10-03); since 2026-10-12 the tile
  // draws the monster's baked head instead (see "a monster on the roster").
  it("a monster gets no hero avatar and no old portrait", () => {
    const [, skeleton] = sacrificeHeroes(account);
    expect(skeleton!.avatarUrl).toBeNull();
    expect(skeleton!.avatarMaskUrl).toBeNull();
    expect(skeleton!.portraitUrl).not.toMatch(/\.jpg/);
  });
});

describe("at most 8 heroes are fed at once", () => {
  it("is the developer's number", () => {
    expect(MAX_FODDER).toBe(8);
  });

  it("takes eight, refuses the ninth and keeps the eight, and a press puts one back", () => {
    let sel: string[] = [];
    for (let i = 1; i <= 8; i++) {
      const r = toggleFodder(sel, `h${i}`);
      expect(r.refused, `hero ${i}`).toBe(false);
      sel = r.selected;
    }
    expect(sel).toHaveLength(8);
    const ninth = toggleFodder(sel, "h9");
    expect(ninth.refused).toBe(true);
    expect(ninth.selected).toEqual(sel);
    const back = toggleFodder(sel, "h3");
    expect(back.refused).toBe(false);
    expect(back.selected).not.toContain("h3");
    expect(toggleFodder(back.selected, "h9").selected).toContain("h9");
  });

  it("the window holds the grid to that number and says so on a refusal", () => {
    const window = read("src/lib/sacrifice/Sacrifice.svelte");
    expect(window).toMatch(/toggleFodder\(selected, id, MAX_FODDER\)/);
    expect(window).toMatch(/Up to \$\{MAX_FODDER\} heroes at a time/);
    // eight small frames under the slot, one per place
    expect(window).toMatch(/Array\.from\(\{ length: MAX_FODDER \}/);
  });
});

describe("SELL ALL asks first, in the developer's words", () => {
  it("names the server's gold, and the coin goes where {gold} stands", () => {
    expect(sellConfirmBody(12345)).toBe("You will receive 12,345 gold {gold}. Do you want to continue?");
    const parts = confirmBodyParts(sellConfirmBody(12345), { gold: "/hud/gold.png" });
    expect(parts).toEqual([
      { text: "You will receive 12,345 gold " },
      { icon: "/hud/gold.png" },
      { text: ". Do you want to continue?" },
    ]);
  });

  it("shows an ellipsis, never a guess, until the server answers", () => {
    expect(sellConfirmBody(null)).toContain("receive … gold");
  });

  it("keeps a token's text when there is no picture for it", () => {
    expect(confirmBodyParts("a {gold} b")).toEqual([{ text: "a " }, { text: "{gold}" }, { text: " b" }]);
  });

  it("is YES / NO, and the coin is the HUD's own gold icon", () => {
    const window = read("src/lib/sacrifice/Sacrifice.svelte");
    expect(window).toMatch(/confirmLabel="YES"/);
    expect(window).toMatch(/icons=\{\{ gold: hudIconUrl\("gold"\) \}\}/);
    expect(read("src/lib/ui/Confirm.svelte")).toMatch(/cancelLabel = "NO"/);
  });
});

describe("the XP bar is the server's projection", () => {
  const p = { levelBefore: 15, xpBefore: 144, levelAfter: 18, xpAfter: 90, xpPerLevel: 150, maxLevel: 20 };

  it("after a level-up shows only the progress in the final level", () => {
    const m = xpBar(p, 396)!;
    expect(m.levelsGained).toBe(3);
    expect(m.base).toBe(0);
    expect(m.fill).toBeCloseTo(90 / 150);
    expect(m.progress).toBe("90 / 150 XP");
  });

  it("with nothing fed shows where the hero stands", () => {
    const m = xpBar({ ...p, levelAfter: 15, xpAfter: 144 }, null)!;
    expect(m.levelsGained).toBe(0);
    expect(m.base).toBeCloseTo(144 / 150);
    expect(m.fill).toBe(0);
    expect(m.progress).toBe("144 / 150 XP");
  });

  it("reaching the cap reads MAX LEVEL", () => {
    expect(xpBar({ ...p, levelAfter: 20, xpAfter: 0 }, 900)!.progress).toBe("MAX LEVEL");
  });

  it("is nothing until the server has answered", () => {
    expect(xpBar(null, 396)).toBeNull();
  });
});

// The audit, 2026-10-12: the dev account's monsters were a letter on an aura
// in every hero bar. They have baked heads of their own (BattlePrep's roster
// draws them); the tiles use the same file.
describe("a monster on the roster", () => {
  it("draws its own baked head in a hero tile, not a monogram", () => {
    const [skeleton, flena] = sacrificeHeroes({
      heroes: [
        { instanceId: "m1", heroId: "skeleton", name: "Skeleton", level: 20 },
        { instanceId: "h1", heroId: "flena", name: "Flena", level: 1 },
      ],
      activeTeam: [], defenseTeam: [],
    });
    expect(skeleton!.avatarUrl).toBeNull();
    expect(skeleton!.portraitUrl).toMatch(/\/monsters\/skeleton\/[^/]+$/);
    // A hero keeps its own head avatar, and no portrait.
    expect(flena!.avatarUrl).not.toBeNull();
    expect(flena!.portraitUrl).toBeNull();
  });
});
