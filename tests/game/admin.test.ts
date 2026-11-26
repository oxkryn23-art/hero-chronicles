/**
 * Admin grants (operator tooling): additive resource grants clamp at zero,
 * energy may exceed the cap, XP runs through normal progression (level-ups +
 * rewards), heroes can be spawned, and bad targets are rejected.
 */

import { describe, it, expect } from "vitest";
import { adminGrant, AdminService } from "../../src/game/admin";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam, STARTER_SCROLLS } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import type { Account } from "../../src/game/types";

const NOW = 1_000_000;
const cfg = DEFAULT_CONFIG;

function acct(): Account {
  return createAccount("p1", NOW, undefined, referenceTeam());
}

describe("adminGrant", () => {
  it("adds gold, scrolls, and items (additive)", () => {
    const a = acct();
    a.gold = 100;
    // Read the balance FIRST rather than naming a number: the point is that a
    // grant ADDS, whatever the account happened to hold (a fresh one holds no
    // scrolls at all now - the tutorial's Shop step hands those over).
    const scrollsBefore = a.inventory.scrolls;
    const res = adminGrant(a, { gold: 500, scrolls: 3, items: { "upgradeq1": 2 } }, NOW, cfg);
    expect(a.gold).toBe(600);
    expect(a.inventory.scrolls).toBe(scrollsBefore + 3);
    expect(a.inventory.items["upgradeq1"]).toBe(2);
    expect(res.balances.gold).toBe(600);
  });

  it("clamps resources at zero (a negative removes)", () => {
    const a = acct();
    a.gold = 100;
    adminGrant(a, { gold: -1000 }, NOW, cfg);
    expect(a.gold).toBe(0);
  });

  it("lets energy exceed the cap (for testing long sessions)", () => {
    const a = acct(); // starts full at the cap (120)
    expect(a.energy).toBe(cfg.energy.cap);
    adminGrant(a, { energy: 50 }, NOW, cfg);
    expect(a.energy).toBe(cfg.energy.cap + 50);
  });

  it("player XP triggers level-ups with their rewards", () => {
    const a = acct(); // level 1, 0 gold
    const res = adminGrant(a, { playerXp: cfg.player.xpPerLevel * 2 }, NOW, cfg);
    expect(a.playerLevel).toBe(3);
    expect(res.playerLevelUps).toHaveLength(2);
    expect(a.gold).toBe(cfg.player.levelReward.gold * 2);
  });

  it("hero XP levels the targeted hero only", () => {
    // Roster unification (2026-08-28): starter ids swapped from
    // h-knight/h-cleric/... to h-dagerna/h-lena/... — this test only cares
    // about "the targeted instance levels, a sibling doesn't", so it moved
    // to whichever two ids the current starter default actually ships.
    const a = acct(); // starters at level 5
    const res = adminGrant(a, { heroXp: { instanceId: "h-dagerna", amount: cfg.heroLevel.xpPerLevel } }, NOW, cfg);
    expect(a.heroes.find((h) => h.instanceId === "h-dagerna")!.level).toBe(6);
    expect(a.heroes.find((h) => h.instanceId === "h-lena")!.level).toBe(5); // untouched
    expect(res.heroLevelUps).toEqual([{ instanceId: "h-dagerna", level: 6 }]);
  });

  it("spawns a fresh hero instance from a template", () => {
    const a = acct();
    const before = a.heroes.length;
    // Roster unification, Phase 2 (2026-08-28): "orc" was removed — any
    // still-live template id works here, this test isn't about that hero.
    const res = adminGrant(a, { addHero: { heroId: "zombie", level: 7 } }, NOW, cfg);
    expect(a.heroes).toHaveLength(before + 1);
    expect(res.addedHero?.heroId).toBe("zombie");
    expect(res.addedHero?.level).toBe(7);
    expect(res.addedHero?.unlockedSpells).toBe(1);
    expect(res.addedHero?.instanceId).toBe("admin-zombie-1");
  });

  it("rejects an unknown hero template", () => {
    expect(() => adminGrant(acct(), { addHero: { heroId: "dragon" } }, NOW, cfg)).toThrowError(RunError);
  });

  it("rejects hero XP to an unknown instance", () => {
    expect(() => adminGrant(acct(), { heroXp: { instanceId: "ghost", amount: 100 } }, NOW, cfg)).toThrowError(RunError);
  });
});

describe("AdminService", () => {
  function setup() {
    const accounts = new InMemoryAccountRepository();
    accounts.save(createAccount("demo", NOW, undefined, referenceTeam()));
    const bans = new InMemoryBanStore();
    const admin = new AdminService({ accounts, bans, clock: fixedClock(NOW), config: cfg });
    return { admin, accounts, bans };
  }

  it("loads, grants, and persists", () => {
    const { admin, accounts } = setup();
    admin.grant("demo", { gold: 1234 });
    expect(accounts.get("demo")!.gold).toBe(1234);
  });

  it("rejects an unknown account", () => {
    const { admin } = setup();
    expect(() => admin.grant("ghost", { gold: 1 })).toThrowError(RunError);
  });

  it("clearAvatarFile: looks up an account's current avatar without mutating it", () => {
    const { admin, accounts } = setup();
    const acc = accounts.get("demo")!;
    acc.avatarFile = "demo-abc123.png";
    accounts.save(acc);

    const res = admin.clearAvatarFile("demo");
    expect(res).toEqual({ accountId: "demo", previousFile: "demo-abc123.png" });
    // read-only — the actual clear is game.setAvatarFile, a separate call the
    // route makes; this lookup alone must never touch the account.
    expect(accounts.get("demo")!.avatarFile).toBe("demo-abc123.png");
  });

  it("clearAvatarFile: an account with no avatar reports null (no-op, not an error)", () => {
    const { admin } = setup();
    const res = admin.clearAvatarFile("demo");
    expect(res).toEqual({ accountId: "demo", previousFile: null });
  });

  it("clearAvatarFile: rejects an unknown account", () => {
    const { admin } = setup();
    expect(() => admin.clearAvatarFile("ghost")).toThrowError(RunError);
  });
});
