/**
 * The Sacrifice Hall's XP bar is the SERVER's projection (quoteSacrifice with
 * a targetId -> projectHeroXp). It is only worth showing if it is exactly what
 * the sacrifice then does - so every case here quotes, then really sacrifices
 * the same heroes on the same account, and holds the quote to the outcome.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { heroLevelCapFor } from "../../src/game/chapters";
import { projectHeroXp } from "../../src/game/progression";
import { RunError } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;

function setup(targetLevel: number, targetXp: number, spares: { id: string; heroId: string; level: number }[]) {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount("p1", NOW, DEFAULT_CONFIG, referenceTeam(), "p1");
  a.playerLevel = 30;
  const target = a.heroes[0]!;
  target.level = targetLevel;
  target.xp = targetXp;
  for (const s of spares) a.heroes.push({ instanceId: s.id, heroId: s.heroId, level: s.level, xp: 0, unlockedSpells: 1 });
  accounts.save(a);
  const service = new GameService({ notify: new NotificationStore(50),
    accounts,
    idempotency: new InMemoryIdempotencyStore<unknown>(),
    clock: fixedClock(NOW),
    config: DEFAULT_CONFIG,
    officialScenes: NO_SCENES,
  });
  return { accounts, service, targetId: target.instanceId };
}

const after = (accounts: InMemoryAccountRepository, id: string) =>
  accounts.get("p1")!.heroes.find((h) => h.instanceId === id)!;

describe("quoteSacrifice's projection", () => {
  it("is where the hero really ends up - several levels gained", () => {
    const spares = Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, heroId: "lich", level: 12 }));
    const { accounts, service, targetId } = setup(3, 40, spares);
    const ids = spares.map((s) => s.id);

    const q = service.quoteSacrifice({ accountId: "p1", fodderIds: ids, targetId });
    expect(q.projection, "a named target gets a projection").toBeDefined();
    const p = q.projection!;
    expect(p.targetId).toBe(targetId);
    expect(p.levelBefore).toBe(3);
    expect(p.xpBefore).toBe(40);
    expect(p.levelAfter - p.levelBefore, "the case must cross levels").toBeGreaterThan(1);

    service.fuseHeroes({ accountId: "p1", targetId, fodderIds: ids });
    const h = after(accounts, targetId);
    expect(p.levelAfter).toBe(h.level);
    expect(p.xpAfter).toBe(h.xp);
    expect(p.xpPerLevel).toBe(DEFAULT_CONFIG.heroLevel.xpPerLevel);
  });

  it("stops at the ACCOUNT's level cap, the same cap the sacrifice uses", () => {
    const spares = Array.from({ length: 8 }, (_, i) => ({ id: `f${i}`, heroId: "lich", level: 20 }));
    const { accounts, service, targetId } = setup(1, 0, spares);
    const cap = heroLevelCapFor(accounts.get("p1")!, DEFAULT_CONFIG);
    const ids = spares.map((s) => s.id);

    const p = service.quoteSacrifice({ accountId: "p1", fodderIds: ids, targetId }).projection!;
    expect(p.maxLevel).toBe(cap);
    expect(p.levelAfter).toBe(cap);

    service.fuseHeroes({ accountId: "p1", targetId, fodderIds: ids });
    const h = after(accounts, targetId);
    expect(h.level).toBe(cap);
    expect(p.xpAfter).toBe(h.xp);
  });

  it("leaves the account untouched - a quote is read-only", () => {
    const { accounts, service, targetId } = setup(5, 77, [{ id: "f0", heroId: "lich", level: 10 }]);
    service.quoteSacrifice({ accountId: "p1", fodderIds: ["f0"], targetId });
    const h = after(accounts, targetId);
    expect([h.level, h.xp]).toEqual([5, 77]);
    expect(accounts.get("p1")!.heroes.some((x) => x.instanceId === "f0")).toBe(true);
  });

  it("with nothing selected still says where the receiver stands", () => {
    const { service, targetId } = setup(5, 77, []);
    const q = service.quoteSacrifice({ accountId: "p1", fodderIds: [], targetId });
    expect(q.xp).toBe(0);
    expect(q.projection).toMatchObject({ levelBefore: 5, xpBefore: 77, levelAfter: 5, xpAfter: 77 });
  });

  it("is left out without a target, and refuses a hero the account does not own", () => {
    const { service } = setup(5, 0, [{ id: "f0", heroId: "lich", level: 10 }]);
    expect(service.quoteSacrifice({ accountId: "p1", fodderIds: ["f0"] }).projection).toBeUndefined();
    try {
      service.quoteSacrifice({ accountId: "p1", fodderIds: ["f0"], targetId: "nobody" });
      throw new Error("expected a refusal");
    } catch (err) {
      expect((err as RunError).code).toBe("UNOWNED_HERO");
    }
  });
});

describe("projectHeroXp", () => {
  it("never touches the hero it projects", () => {
    const a = createAccount("p2", NOW, DEFAULT_CONFIG, referenceTeam(), "p2");
    const hero = { ...a.heroes[0]!, level: 2, xp: 10 };
    const p = projectHeroXp(a, hero, 10_000, DEFAULT_CONFIG);
    expect(p.levelAfter).toBeGreaterThan(2);
    expect([hero.level, hero.xp]).toEqual([2, 10]);
  });
});
