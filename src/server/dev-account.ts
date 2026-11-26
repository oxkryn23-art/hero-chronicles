/**
 * The unlimited DEV TEST ACCOUNT — one account with every character, every
 * region and effectively bottomless currency, for testing the whole game
 * repeatedly without grinding or re-seeding.
 *
 * ── WHY IT IS SHAPED THIS WAY ────────────────────────────────────────────
 *
 * TOP-UP, NOT "DON'T DEDUCT". Gold leaves an account in five separate places
 * (gear.ts's upgrade, guild.ts's create, the Daily Shop's buy, service.ts's
 * autoplay unlock, spellunlock.ts) — all of them pure domain code a real
 * player runs too. Making any of them skip the deduction for one account
 * would mean five special cases inside that shared logic, and would hide the
 * exact bug class you most want to catch: a purchase that charges the WRONG
 * amount looks identical to a correct one if the balance never moves.
 *
 * So the deduction stays completely real, and this module tops the balance
 * back up afterwards — from ONE place (the account read), and only once it
 * has fallen BELOW a threshold. The threshold is what keeps the deduction
 * observable: at 1,000,000 gold with a 100,000 floor, ~360 consecutive
 * spell unlocks (2,500 each) are individually visible before a refill ever
 * happens. You can still catch a wrong charge; you just cannot run dry.
 *
 * REGIONS ARE SEEDED DIRECTLY, and that is not a workaround. Verified in
 * code (2026-08-29): nothing anywhere recomputes `unlockedRegions`.
 * WorldMapScene.svelte applies the server value at boot by DELETING from its
 * own locked set, and Start.js's checkUnlocks() only ever evaluates a rule
 * whose region is STILL locked — an already-unlocked region is skipped
 * outright, so a seeded list cannot be overwritten. Filling `dungeonWins`
 * instead would NOT work: Start.js's UNLOCK_RULES has rules for only 3 of
 * the 10 regions (nelychbo / hellvorge / arena); the other 7 have no rule at
 * all and no amount of clears will open them. Written onto the account, not
 * through GameService.unlockRegion: that one now checks the shared rules
 * (src/game/regions.ts) and refuses a region without one, which is the point
 * for a player and the opposite of what a dev account wants.
 *
 * HEROES GO THROUGH adminGrant({ addHero }), never a hand-written object.
 * That path validates the template exists, clamps the level and builds the
 * HeroInstance itself — the shape is correct by construction. It matters
 * because InMemoryAccountRepository.hydrate() does NO validation at all
 * (it just trusts the persisted JSON), so a malformed account written by
 * hand would not fail on load — it would fail much later, somewhere else.
 *
 * ── SAFETY ───────────────────────────────────────────────────────────────
 *
 * Every entry point here is behind the server's own DEV_TOOLS env flag,
 * which is unset in production (see docs/.env.example). On top of that the
 * account id is `dev`, which no login path can ever resolve to:
 * createGuest() mints a fresh `guest:<uuid>`. It has no session of its own. The only way in is the
 * DEV_TOOLS-gated POST /api/dev/login, which does not exist (404) in a
 * production build — so even if a `.data/state.json` containing this account
 * were shipped by accident, it would be an unreachable row of JSON.
 */
import type { AdminService } from "../game/admin";
import { createAccount } from "../game/config";
import type { AccountRepository } from "../game/repository";
import type { GameService } from "../game/service";
import type { Account, GameConfig } from "../game/types";

/** The one account id this whole module is about. Not a guest id
 *  on purpose — see the safety note above. */
export const DEV_ACCOUNT_ID = "dev";
export const DEV_ACCOUNT_NAME = "DevTester";

/**
 * The top-up rule: when a balance falls BELOW `floor`, restore it to
 * `target`. Never a hard "always max" — see this module's own header for why
 * the gap between the two numbers is the point, not an accident.
 */
export const DEV_INFINITE_CURRENCY = {
  gold: { floor: 100_000, target: 1_000_000 },
  /** Deliberately above the regen cap — adminGrant's own energy grant is
   *  documented as cap-free for exactly this kind of testing. */
  energy: { floor: 500, target: 5_000 },
  scrolls: { floor: 100, target: 500 },
  premiumScrolls: { floor: 100, target: 500 },
} as const;

/**
 * Every region on the world map (Start.js's own REGIONS list). Four of these
 * have no content yet and only show a "Soon" toast — they are included
 * anyway so the map has no locked plaques left to distract from testing.
 */
export const ALL_REGION_IDS = [
  "nelychbo", "windhaven", "sunderash", "frosthold", "dragonscar",
  "verdanthia", "mirehollow", "hellvorge", "aurelium", "arena",
] as const;

/**
 * Restore any balance that has dropped below its floor. Returns true if it
 * changed anything (the caller then saves).
 *
 * Pure and account-scoped: the CALLER decides whether this account is
 * eligible (id + DEV_TOOLS), so this function itself has no env access and
 * is trivially unit-testable.
 */
export function topUpDevAccount(account: Account): boolean {
  const c = DEV_INFINITE_CURRENCY;
  let changed = false;
  if (account.gold < c.gold.floor) { account.gold = c.gold.target; changed = true; }
  if (account.energy < c.energy.floor) { account.energy = c.energy.target; changed = true; }
  if (account.inventory.scrolls < c.scrolls.floor) {
    account.inventory.scrolls = c.scrolls.target; changed = true;
  }
  if ((account.inventory.premiumScrolls ?? 0) < c.premiumScrolls.floor) {
    account.inventory.premiumScrolls = c.premiumScrolls.target; changed = true;
  }
  return changed;
}

export interface DevSeedResult {
  accountId: string;
  heroes: { heroId: string; instanceId: string; level: number }[];
  skipped: string[];
  /** Heroes dropped because their template no longer exists (see the prune below). */
  pruned: { heroId: string; instanceId: string }[];
  regions: string[];
  clears: Record<string, number>;
  gold: number;
  energy: number;
  playerLevel: number;
}

export interface DevSeedDeps {
  accounts: AccountRepository;
  admin: AdminService;
  game: GameService;
  config: GameConfig;
  now: number;
}

/**
 * Create (or top up in place) the dev account. Idempotent: re-running it on
 * an existing dev account adds only what is missing, so it doubles as a
 * "repair" command after new content lands.
 *
 * `heroIds` defaults to every registered HeroTemplate that also has combat
 * sprites — i.e. every character that can actually be DRAWN in a battle,
 * which is what "all characters unlocked" means for testing. Passed in by
 * the caller rather than derived here, because the sprite registry lives in
 * `web/` and this is server code.
 */
export function seedDevAccount(deps: DevSeedDeps, heroIds: string[], heroLevel?: number): DevSeedResult {
  const { accounts, admin, game, config, now } = deps;
  // adminGrant clamps this itself, but reading the cap here keeps the seed
  // honest if maxLevel ever moves (today: 20).
  const lvl = heroLevel ?? config.heroLevel.maxLevel;

  let account = accounts.get(DEV_ACCOUNT_ID);
  if (!account) {
    // Start from an EMPTY roster so the account holds exactly `heroIds` and
    // nothing else — createAccount's own default starters would otherwise be
    // duplicated by the addHero grants below.
    account = createAccount(DEV_ACCOUNT_ID, now, config, [], DEV_ACCOUNT_NAME);
    account.kind = "infra"; // a dev fixture, never a participant
    account.nameSet = true; // skip the name-entry screen
    // "Tutorial finished" is `tutorialDone` (index.ts's own `tActive` check);
    // the step index goes past the end too so the two can never disagree.
    account.tutorialStep = config.tutorial.steps.length;
    account.tutorialDone = true;
    accounts.save(account);
  }

  // Heroes — one adminGrant per missing template (validated + correctly
  // shaped by that path; see the header note on hydrate() doing no checks).
  const owned = new Set(account.heroes.map((h) => h.heroId));
  const heroes: DevSeedResult["heroes"] = [];
  const skipped: string[] = [];
  const pruned: DevSeedResult["pruned"] = [];
  for (const heroId of heroIds) {
    if (owned.has(heroId)) continue;
    if (!config.heroes[heroId]) { skipped.push(heroId); continue; } // template removed since
    const r = admin.grant(DEV_ACCOUNT_ID, { addHero: { heroId, level: lvl } });
    if (r.addedHero) {
      heroes.push({ heroId, instanceId: r.addedHero.instanceId, level: r.addedHero.level });
    }
  }

  // Regions — every one, straight onto the account (see the header note on
  // why this is the only way, and why it cannot be overwritten).
  account = accounts.get(DEV_ACCOUNT_ID)!;
  for (const id of ALL_REGION_IDS) {
    if (!account.unlockedRegions.includes(id)) account.unlockedRegions.push(id);
  }

  // Clears: NOT what unlocks regions (that is the seed above), but real
  // `dungeonWins` still gate quick play (quickPlay.unlockWins) and the
  // client-side Hard-mode flag, so fill them too.
  for (const d of Object.keys(config.dungeons)) {
    account.dungeonWins[d] = Math.max(account.dungeonWins[d] ?? 0, config.quickPlay.unlockWins);
  }

  account.autoplayUnlocked = true;
  accounts.save(account);

  // Prune heroes whose template has since been REMOVED from config. This is
  // what makes re-seeding a genuine repair rather than an append-only top-up:
  // a HeroInstance whose heroId no longer resolves has no stats, no art and no
  // skills, so it shows up in battle as a broken slot — exactly the placeholder
  // problem this account exists to avoid. Not hypothetical: the roster
  // unification in flight (2026-08-29) prunes 8 templates, and this account
  // holds one of them.
  //
  // Dropping a hero also drops its `equipped` slot map, which is the right
  // outcome — the GearInstances themselves live on `account.gear` and simply
  // become unequipped again, never orphaned.
  {
    const a = accounts.get(DEV_ACCOUNT_ID)!;
    const gone = a.heroes.filter((h) => !config.heroes[h.heroId]);
    if (gone.length > 0) {
      const dead = new Set(gone.map((h) => h.instanceId));
      const topUp = a.activeTeam.some((id) => dead.has(id)); // the prune broke the team
      a.heroes = a.heroes.filter((h) => !dead.has(h.instanceId));
      // Teams reference instanceIds, so they have to lose the same entries or
      // buildPlayerTeam would fail on an id the account no longer owns.
      a.activeTeam = a.activeTeam.filter((id) => !dead.has(id));
      a.defenseTeam = a.defenseTeam.filter((id) => !dead.has(id));
      a.guildDefenseTeam = a.guildDefenseTeam.filter((id) => !dead.has(id));
      accounts.save(a);
      for (const h of gone) pruned.push({ heroId: h.heroId, instanceId: h.instanceId });
      // A prune can leave a SHORT team (3 of 4), which the empty-only fill
      // below would not repair. Top it back up from the surviving roster —
      // but only because the prune is what made the gap, so a team the
      // developer deliberately arranged smaller is still never touched.
      if (topUp && a.activeTeam.length < 4 && a.heroes.length > a.activeTeam.length) {
        const inTeam = new Set(a.activeTeam);
        for (const h of a.heroes) {
          if (a.activeTeam.length >= 4) break;
          if (!inTeam.has(h.instanceId)) { a.activeTeam.push(h.instanceId); inTeam.add(h.instanceId); }
        }
        a.defenseTeam = [...a.activeTeam];
        a.guildDefenseTeam = [...a.activeTeam];
        accounts.save(a);
      }
    }
  }

  // Teams. createAccount() derives activeTeam/defenseTeam from the heroes it
  // was handed — and this account is deliberately created with NONE (so the
  // grants above are its whole roster), which leaves both teams EMPTY. Found
  // live on the first seed: an empty activeTeam means no battle can start at
  // all. Filled through the validated setActiveTeam / setDefenseTeam paths
  // (size/ownership/duplicate checks) rather than by assigning the arrays
  // directly. Only when empty, so a team the developer has since arranged is
  // never overwritten by a re-seed.
  const roster = accounts.get(DEV_ACCOUNT_ID)!;
  if (roster.activeTeam.length === 0 && roster.heroes.length > 0) {
    const team = roster.heroes.slice(0, 4).map((h) => h.instanceId);
    game.setActiveTeam({ accountId: DEV_ACCOUNT_ID, instanceIds: team });
    game.setDefenseTeam({ accountId: DEV_ACCOUNT_ID, instanceIds: team });
    game.setGuildDefenseTeam({ accountId: DEV_ACCOUNT_ID, instanceIds: team });
  }

  // Player level: granted as real XP so the level-ups and their rewards
  // reconcile through the actual progression path (progression.ts), rather
  // than writing `playerLevel` directly and leaving XP inconsistent with it.
  // NOTE: adminGrant guards `if (grant.playerXp)`, so a 0 delta is a no-op —
  // only grant when there is genuinely something to add.
  const targetLevel = config.player.maxLevel;
  const wantXp = (targetLevel - 1) * config.player.xpPerLevel;
  const missingXp = wantXp - accounts.get(DEV_ACCOUNT_ID)!.playerXp;
  if (missingXp > 0) admin.grant(DEV_ACCOUNT_ID, { playerXp: missingXp });

  // Currency last, so the level-up rewards above cannot push a balance to a
  // value this then contradicts.
  account = accounts.get(DEV_ACCOUNT_ID)!;
  topUpDevAccount(account);
  accounts.save(account);

  const final = accounts.get(DEV_ACCOUNT_ID)!;
  return {
    accountId: DEV_ACCOUNT_ID,
    heroes,
    skipped,
    pruned,
    regions: [...final.unlockedRegions],
    clears: { ...final.dungeonWins },
    gold: final.gold,
    energy: final.energy,
    playerLevel: final.playerLevel,
  };
}
