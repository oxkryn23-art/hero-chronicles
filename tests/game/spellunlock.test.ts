/**
 * Spell unlocking (the Gold sink): costs Gold, gated by hero level, fails
 * cleanly (no Gold moved), bounded by how many spells a hero has, idempotent.
 */

import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { unlockSpell } from "../../src/game/spellunlock";
import { buildHeroConfig } from "../../src/game/heroes";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { RunError } from "../../src/game/types";
import type { Account, HeroInstance } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
const cfg = DEFAULT_CONFIG; // tiers: [{5,500},{10,1500}]

function accountWith(hero: Partial<HeroInstance> & Pick<HeroInstance, "heroId">, gold: number): Account {
  const a = createAccount("p1", NOW, cfg, [
    { instanceId: "h1", level: 5, xp: 0, unlockedSpells: 1, ...hero },
  ]);
  a.gold = gold;
  return a;
}

// Roster unification, Phase 2 (2026-08-28): "knight"/"goblin" were removed
// (see config.ts's own HEROES comment) — substituted with dagerna (3 skills,
// like knight had); the "all spells unlocked" test below builds its own
// 2-skill template, since every live one has 3 since the 2026-10-05 kits.
describe("unlockSpell", () => {
  it("unlocks the 2nd spell for Gold and adds it to the kit", () => {
    const account = accountWith({ heroId: "dagerna", level: 5, unlockedSpells: 1 }, 1000);

    const result = unlockSpell({ account, unlockId: "u1", instanceId: "h1", config: cfg });

    // The id from the template's own slot, not typed out: a kit rename moves it.
    expect(result).toMatchObject({ spellIndex: 1, spellId: DEFAULT_CONFIG.heroes.dagerna!.skills[1]!.id, goldSpent: 800 });
    expect(account.gold).toBe(200); // 1000 - 800
    expect(account.heroes[0]!.unlockedSpells).toBe(2);
    // The engine config now exposes 2 skills.
    expect(buildHeroConfig(cfg.heroes.dagerna!, 5, account.heroes[0]!.unlockedSpells).skills).toHaveLength(2);
  });

  it("blocks the 3rd spell until level 10", () => {
    const account = accountWith({ heroId: "dagerna", level: 5, unlockedSpells: 2 }, 5000);
    try {
      unlockSpell({ account, unlockId: "u1", instanceId: "h1", config: cfg });
      throw new Error("expected RunError");
    } catch (err) {
      expect((err as RunError).code).toBe("SPELL_LEVEL_LOCKED");
    }
    expect(account.gold).toBe(5000); // unchanged

    account.heroes[0]!.level = 10;
    const ok = unlockSpell({ account, unlockId: "u2", instanceId: "h1", config: cfg });
    expect(ok).toMatchObject({ spellIndex: 2, goldSpent: 2500 });
    expect(account.heroes[0]!.unlockedSpells).toBe(3);
  });

  it("rejects insufficient gold without mutating", () => {
    const account = accountWith({ heroId: "dagerna", level: 5, unlockedSpells: 1 }, 100);
    expect(() => unlockSpell({ account, unlockId: "u1", instanceId: "h1", config: cfg })).toThrowError(RunError);
    expect(account.gold).toBe(100);
    expect(account.heroes[0]!.unlockedSpells).toBe(1);
  });

  it("rejects when all of a hero's spells are unlocked", () => {
    // A template with only 2 skills -> max unlock is 2, even though 2 tiers
    // exist. Every live template has 3 since the 2026-10-05 kits (the skeleton
    // had 2 before), so the 2-skill one is the skeleton cut to two here.
    const skeleton = cfg.heroes.skeleton!;
    const twoSkills = { ...cfg, heroes: { ...cfg.heroes, skeleton: { ...skeleton, skills: skeleton.skills.slice(0, 2) } } };
    const account = accountWith({ heroId: "skeleton", level: 20, unlockedSpells: 2 }, 100000);
    try {
      unlockSpell({ account, unlockId: "u1", instanceId: "h1", config: twoSkills });
      throw new Error("expected RunError");
    } catch (err) {
      expect((err as RunError).code).toBe("ALL_SPELLS_UNLOCKED");
    }
  });

  it("rejects an unowned hero", () => {
    const account = accountWith({ heroId: "dagerna" }, 1000);
    expect(() => unlockSpell({ account, unlockId: "u1", instanceId: "ghost", config: cfg })).toThrowError(RunError);
  });
});

describe("unlock idempotency (service)", () => {
  it("does not double-charge a retried unlock", () => {
    const accounts = new InMemoryAccountRepository();
    accounts.save(accountWith({ heroId: "dagerna", level: 5, unlockedSpells: 1 }, 1000));
    const service = new GameService({ notify: new NotificationStore(50),
      accounts,
      idempotency: new InMemoryIdempotencyStore<unknown>(),
      clock: fixedClock(NOW),
      config: cfg,
      officialScenes: NO_SCENES,
    });

    const req = { accountId: "p1", instanceId: "h1", unlockId: "u-A" };
    const first = service.unlockSpell(req);
    const second = service.unlockSpell(req);

    expect(second).toEqual(first);
    expect(service.getAccount("p1")!.gold).toBe(200); // charged once (1000 - 800)
    expect(service.getAccount("p1")!.heroes[0]!.unlockedSpells).toBe(2);
  });
});
