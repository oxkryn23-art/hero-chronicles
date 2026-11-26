/**
 * SELL ALL (and SACRIFICE ALL) that would leave fewer heroes than the server
 * lets an account keep are LOCKED with that reason (2026-10-19,
 * lib/ui/lockHint.ts) instead of pressing into the server's FUSE_LAST /
 * HERO_SELL_LAST refusal and its red error toast. The floor is the server's
 * own config value, and the test asks the server's own sell for it.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "", seamSlice: () => null }));

import Sacrifice from "./Sacrifice.svelte";
import { keepLock } from "./sacrificeLayout";
import { DEFAULT_CONFIG, createAccount } from "../../../../src/game/config";
import { sellHeroes } from "../../../../src/game/heroSell";
import type { AccountView } from "../api";

const realGetContext = HTMLCanvasElement.prototype.getContext;
const realToDataURL = HTMLCanvasElement.prototype.toDataURL;
beforeEach(() => {
  const noop = (): unknown => new Proxy(() => {}, { get: (_t, k) => (k === "then" ? undefined : noop()), apply: () => noop() });
  HTMLCanvasElement.prototype.getContext = (() => noop()) as never;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,";
});
afterEach(() => {
  document.body.innerHTML = "";
  HTMLCanvasElement.prototype.getContext = realGetContext;
  HTMLCanvasElement.prototype.toDataURL = realToDataURL;
});

const MIN = DEFAULT_CONFIG.fuse.minHeroesKept;
const hero = (i: number) => ({ instanceId: `h${i}`, heroId: "flena", name: `Hero${i}`, rarity: "common", element: "fire", level: 1, maxLevel: 20 });

describe("keepLock", () => {
  it("locks exactly when fewer than the floor would be left", () => {
    expect(keepLock(MIN + 2, 2, MIN)).toBeNull();
    expect(keepLock(MIN + 2, 3, MIN)).toBe(`You must keep at least ${MIN} heroes (this would leave ${MIN - 1})`);
    expect(keepLock(MIN, 0, MIN)).toBeNull(); // nothing picked: the buttons are plainly off
  });
});

describe("keepLock against the server's own sell", () => {
  it("locks exactly the sales the server refuses, and only those", () => {
    const heroId = Object.keys(DEFAULT_CONFIG.heroes)[0]!;
    for (const picked of [1, 2, 3]) {
      const acc = createAccount("a", 0, DEFAULT_CONFIG,
        Array.from({ length: MIN + 2 }, (_, i) => ({ instanceId: `h${i}`, heroId, level: 1, xp: 0 })) as never);
      acc.activeTeam = []; acc.defenseTeam = []; acc.guildDefenseTeam = []; // a fielded hero is its own refusal
      const ids = acc.heroes.slice(0, picked).map((h) => h.instanceId);
      let refused: string | null = null;
      try { sellHeroes(acc, ids, DEFAULT_CONFIG); } catch (e) { refused = (e as { code?: string }).code ?? "?"; }
      const locked = keepLock(MIN + 2, picked, DEFAULT_CONFIG.fuse.minHeroesKept);
      expect(refused === null || refused === "HERO_SELL_LAST").toBe(true);
      expect([picked, refused === "HERO_SELL_LAST"]).toEqual([picked, locked !== null]);
    }
  });
});

describe("the Sacrifice screen's SELL ALL", () => {
  function open(count: number) {
    const onSell = vi.fn();
    const account = { id: "me", gold: 0, heroes: Array.from({ length: count }, (_, i) => hero(i)), activeTeam: [], defenseTeam: [] } as unknown as AccountView;
    const r = render(Sacrifice, {
      props: { account, onSacrifice: vi.fn(), onSell, onQuoteSacrifice: async () => null, onQuoteSell: async () => ({ gold: 1 }) },
    });
    const by = (label: string) => r.container.ownerDocument.querySelector<HTMLElement>(`[aria-label="${label}"]`)!;
    return { ...r, onSell, by };
  }

  it("leaving one hero fewer than the floor: locked with the reason, no confirmation", async () => {
    const { by, onSell, container } = open(MIN + 1);
    await fireEvent.click(by("Select Hero0"));
    expect(by("SELL ALL").classList.contains("is-locked")).toBe(false);
    await fireEvent.click(by("Select Hero1"));
    const sell = by("SELL ALL");
    expect(sell.dataset.lockReason).toBe(`You must keep at least ${MIN} heroes (this would leave ${MIN - 1})`);
    await fireEvent.click(sell);
    expect(container.ownerDocument.querySelector(".ui-confirm-body")).toBeNull();
    expect(onSell).not.toHaveBeenCalled();
  });
});
