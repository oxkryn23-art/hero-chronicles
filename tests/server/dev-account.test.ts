/**
 * The unlimited dev test account (src/server/dev-account.ts).
 *
 * The point of these tests is the THRESHOLD, not the numbers: a top-up that
 * fires on every read would hide a purchase charging the wrong amount, which
 * is exactly the bug class this account exists to help catch. So the tests
 * below assert both halves — it refills when genuinely low, and it leaves a
 * spent balance alone while it is still comfortably above the floor.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import {
  ALL_REGION_IDS,
  DEV_ACCOUNT_ID,
  DEV_ACCOUNT_NAME,
  DEV_INFINITE_CURRENCY,
  seedDevAccount,
  topUpDevAccount,
} from "../../src/server/dev-account";
import { AdminService } from "../../src/game/admin";
import { GameService } from "../../src/game/service";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { InMemoryAccountRepository, InMemoryBanStore, InMemoryIdempotencyStore } from "../../src/game/repository";
import type { Account } from "../../src/game/types";
import { NO_SCENES } from "../game/scenes.fixture";

const NOW = 1_800_000_000_000;
const clock = { now: () => NOW };

function freshDeps() {
  const accounts = new InMemoryAccountRepository();
  const config = DEFAULT_CONFIG;
  const admin = new AdminService({ accounts, bans: new InMemoryBanStore(), clock, config });
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock, config, officialScenes: NO_SCENES });
  return { accounts, admin, game, config, now: NOW };
}

/** A plain account with every balance set high, for the "leave it alone" cases. */
function richAccount(): Account {
  const a = createAccount("x", NOW, DEFAULT_CONFIG);
  a.gold = 1_000_000;
  a.energy = 5_000;
  a.inventory.scrolls = 500;
  a.inventory.premiumScrolls = 500;
  return a;
}

describe("topUpDevAccount", () => {
  it("does nothing while every balance is above its floor", () => {
    const a = richAccount();
    expect(topUpDevAccount(a)).toBe(false);
    expect(a.gold).toBe(1_000_000);
  });

  // THE point: a real purchase must stay visible in the balance.
  it("leaves a spent balance alone as long as it is still above the floor", () => {
    const a = richAccount();
    a.gold -= 2_500; // one spell unlock
    expect(topUpDevAccount(a)).toBe(false);
    expect(a.gold).toBe(997_500); // the deduction is still there to inspect
  });

  it("refills gold only once it drops below the floor", () => {
    const a = richAccount();
    a.gold = DEV_INFINITE_CURRENCY.gold.floor; // exactly ON the floor is not below it
    expect(topUpDevAccount(a)).toBe(false);
    a.gold = DEV_INFINITE_CURRENCY.gold.floor - 1;
    expect(topUpDevAccount(a)).toBe(true);
    expect(a.gold).toBe(DEV_INFINITE_CURRENCY.gold.target);
  });

  it("refills each currency independently", () => {
    const a = richAccount();
    a.energy = 0;
    expect(topUpDevAccount(a)).toBe(true);
    expect(a.energy).toBe(DEV_INFINITE_CURRENCY.energy.target);
    expect(a.gold).toBe(1_000_000); // untouched
    expect(a.inventory.scrolls).toBe(500);
    expect(a.inventory.premiumScrolls).toBe(500);
  });

  it("survives an old save with no premiumScrolls field", () => {
    const a = richAccount();
    delete (a.inventory as { premiumScrolls?: number }).premiumScrolls;
    expect(topUpDevAccount(a)).toBe(true);
    expect(a.inventory.premiumScrolls).toBe(DEV_INFINITE_CURRENCY.premiumScrolls.target);
  });

  it("the floor is far enough below the target to keep spending observable", () => {
    // ~360 consecutive 2500-gold unlocks before a refill can fire.
    const room = DEV_INFINITE_CURRENCY.gold.target - DEV_INFINITE_CURRENCY.gold.floor;
    expect(room).toBeGreaterThan(2_500 * 100);
  });
});

describe("seedDevAccount", () => {
  it("creates the account with exactly the requested heroes and nothing else", () => {
    const deps = freshDeps();
    const r = seedDevAccount(deps, ["lena", "ryass", "dagerna"]);
    expect(r.accountId).toBe(DEV_ACCOUNT_ID);
    const a = deps.accounts.get(DEV_ACCOUNT_ID)!;
    expect(a.name).toBe(DEV_ACCOUNT_NAME);
    // no createAccount default starters left over alongside the granted ones
    expect(a.heroes.map((h) => h.heroId).sort()).toEqual(["dagerna", "lena", "ryass"]);
  });

  it("unlocks every region on the world map", () => {
    const deps = freshDeps();
    const r = seedDevAccount(deps, ["lena"]);
    expect([...r.regions].sort()).toEqual([...ALL_REGION_IDS].sort());
  });

  it("fills clears on every dungeon to at least the quick-play gate", () => {
    const deps = freshDeps();
    const r = seedDevAccount(deps, ["lena"]);
    for (const id of Object.keys(DEFAULT_CONFIG.dungeons)) {
      expect(r.clears[id]).toBeGreaterThanOrEqual(DEFAULT_CONFIG.quickPlay.unlockWins);
    }
  });

  it("skips (and reports) a heroId whose template no longer exists, without throwing", () => {
    const deps = freshDeps();
    const r = seedDevAccount(deps, ["lena", "definitely-not-a-hero"]);
    expect(r.skipped).toEqual(["definitely-not-a-hero"]);
    expect(r.heroes.map((h) => h.heroId)).toEqual(["lena"]);
  });

  it("levels the account to the player cap and unlocks autoplay", () => {
    const deps = freshDeps();
    const r = seedDevAccount(deps, ["lena"]);
    expect(r.playerLevel).toBe(DEFAULT_CONFIG.player.maxLevel);
    expect(deps.accounts.get(DEV_ACCOUNT_ID)!.autoplayUnlocked).toBe(true);
  });

  it("clamps hero level to the hero cap", () => {
    const deps = freshDeps();
    const r = seedDevAccount(deps, ["lena"], 999);
    expect(r.heroes[0]!.level).toBe(DEFAULT_CONFIG.heroLevel.maxLevel);
  });

  it("marks the tutorial finished rather than leaving it active", () => {
    const deps = freshDeps();
    seedDevAccount(deps, ["lena"]);
    const a = deps.accounts.get(DEV_ACCOUNT_ID)!;
    // index.ts computes `active = !tutorialDone && step < steps.length`
    expect(a.tutorialDone).toBe(true);
    expect(a.tutorialStep).toBeGreaterThanOrEqual(DEFAULT_CONFIG.tutorial.steps.length);
  });

  it("is idempotent — re-seeding adds nothing and duplicates no hero", () => {
    const deps = freshDeps();
    const first = seedDevAccount(deps, ["lena", "ryass"]);
    const again = seedDevAccount(deps, ["lena", "ryass"]);
    expect(again.heroes).toEqual([]); // nothing NEW added
    expect(deps.accounts.get(DEV_ACCOUNT_ID)!.heroes).toHaveLength(first.heroes.length);
  });

  it("adds only the missing hero when re-seeded with a longer roster", () => {
    const deps = freshDeps();
    seedDevAccount(deps, ["lena"]);
    const second = seedDevAccount(deps, ["lena", "ryass"]);
    expect(second.heroes.map((h) => h.heroId)).toEqual(["ryass"]);
    expect(deps.accounts.get(DEV_ACCOUNT_ID)!.heroes.map((h) => h.heroId).sort()).toEqual(["lena", "ryass"]);
  });

  it("starts the account with full currency", () => {
    const deps = freshDeps();
    const r = seedDevAccount(deps, ["lena"]);
    expect(r.gold).toBe(DEV_INFINITE_CURRENCY.gold.target);
    expect(deps.accounts.get(DEV_ACCOUNT_ID)!.inventory.premiumScrolls).toBe(DEV_INFINITE_CURRENCY.premiumScrolls.target);
    expect(r.energy).toBe(DEV_INFINITE_CURRENCY.energy.target);
  });
});

describe("seedDevAccount: teams", () => {
  // Found live on the first real seed: createAccount() derives both teams
  // from the heroes it is handed, and this account is created with none, so
  // both came out EMPTY and no battle could be started at all.
  it("fills the active and defense team, which would otherwise be empty", () => {
    const deps = freshDeps();
    seedDevAccount(deps, ["flena", "lena", "ryass", "grayet", "dagerna"]);
    const a = deps.accounts.get(DEV_ACCOUNT_ID)!;
    expect(a.activeTeam).toHaveLength(4);
    expect(a.defenseTeam).toHaveLength(4);
    // every id is genuinely owned
    const owned = new Set(a.heroes.map((h) => h.instanceId));
    for (const id of a.activeTeam) expect(owned.has(id)).toBe(true);
  });

  it("does not overwrite a team the developer has already arranged", () => {
    const deps = freshDeps();
    seedDevAccount(deps, ["flena", "lena", "ryass", "grayet", "dagerna"]);
    const a = deps.accounts.get(DEV_ACCOUNT_ID)!;
    const chosen = [a.heroes[4]!.instanceId, a.heroes[0]!.instanceId];
    deps.game.setActiveTeam({ accountId: DEV_ACCOUNT_ID, instanceIds: chosen });
    seedDevAccount(deps, ["flena", "lena", "ryass", "grayet", "dagerna"]);
    expect(deps.accounts.get(DEV_ACCOUNT_ID)!.activeTeam).toEqual(chosen);
  });

  it("caps the team at 4 even with a bigger roster", () => {
    const deps = freshDeps();
    seedDevAccount(deps, ["flena", "lena", "ryass", "grayet", "dagerna", "witch", "zombie"]);
    expect(deps.accounts.get(DEV_ACCOUNT_ID)!.activeTeam).toHaveLength(4);
  });
});

describe("seedDevAccount: prune", () => {
  // Re-seeding must be a REPAIR, not just an append: a hero whose template was
  // removed from config has no stats/art/skills and renders as a broken slot.
  it("drops a hero whose template no longer exists, and reports it", () => {
    const deps = freshDeps();
    seedDevAccount(deps, ["lena", "ryass"]);
    // simulate the template being pruned from config between two seeds
    const shrunk = { ...deps.config, heroes: { ...deps.config.heroes } } as typeof deps.config;
    delete (shrunk.heroes as Record<string, unknown>).ryass;

    const r = seedDevAccount({ ...deps, config: shrunk }, ["lena"]);
    expect(r.pruned.map((p) => p.heroId)).toEqual(["ryass"]);
    const a = deps.accounts.get(DEV_ACCOUNT_ID)!;
    expect(a.heroes.map((h) => h.heroId)).toEqual(["lena"]);
  });

  it("removes the pruned hero from both teams and tops the team back up to 4", () => {
    const deps = freshDeps();
    seedDevAccount(deps, ["lena", "ryass", "dagerna", "grayet", "flena"]);
    const before = deps.accounts.get(DEV_ACCOUNT_ID)!;
    const doomed = before.heroes.find((h) => h.heroId === "ryass")!.instanceId;
    expect(before.activeTeam).toContain(doomed); // it is genuinely in the team first

    const shrunk = { ...deps.config, heroes: { ...deps.config.heroes } } as typeof deps.config;
    delete (shrunk.heroes as Record<string, unknown>).ryass;
    seedDevAccount({ ...deps, config: shrunk }, ["lena", "dagerna", "grayet", "flena"]);

    const a = deps.accounts.get(DEV_ACCOUNT_ID)!;
    expect(a.activeTeam).not.toContain(doomed);
    expect(a.defenseTeam).not.toContain(doomed);
    expect(a.activeTeam).toHaveLength(4); // refilled from the survivors
    const owned = new Set(a.heroes.map((h) => h.instanceId));
    for (const id of a.activeTeam) expect(owned.has(id)).toBe(true);
  });

  it("prunes nothing when every template is still present", () => {
    const deps = freshDeps();
    seedDevAccount(deps, ["lena", "ryass"]);
    expect(seedDevAccount(deps, ["lena", "ryass"]).pruned).toEqual([]);
  });
});
