/**
 * A PvE fight given up (a dungeon's QUIT, the designer 2026-10-18): the
 * server ends it as a loss where it stands - nobody falls, no turn is played -
 * and settles it as a lost fight at a quit's OWN share of Gold and XP
 * (config.forfeitShare, the designer 2026-10-18: 5 % of a win, against a
 * played loss's 20 % in config.defeatShare), nothing inside the tutorial, no
 * loot, no clear, once.
 *
 * The fractions and the dungeon are this file's own: a forfeit 0.07 of the
 * gold and 0.03 of the XP, a played loss 0.37 and 0.13, on a dungeon whose
 * numbers are all different, so a forfeit paid as a loss, as a win, as
 * nothing, or by any other rule comes out as some other number.
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ManualBattles, type ManualState } from "../../src/server/manual";
import { SubmitError } from "../../src/server/sessions";
import { FORFEIT_SKILL } from "../../src/engine/manual";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import type { Account, DungeonDef, GameConfig } from "../../src/game/types";
import { NO_SCENES } from "../game/scenes.fixture";

const NOW = 1_000_000;
const BASE = DEFAULT_CONFIG.dungeons["nelychbo-2"]!;
const DUNGEON: DungeonDef = {
  ...BASE,
  id: "forfeit-test",
  loot: { goldMin: 1000, goldMax: 1300, scrollChance: 100, items: [{ itemId: "mat-ore", chance: 100 }] },
  rewardXp: 700,
  heroXp: 300,
};
const CONFIG: GameConfig = {
  ...DEFAULT_CONFIG,
  defeatShare: { goldFrac: 0.37, xpFrac: 0.13 },
  forfeitShare: { goldFrac: 0.07, xpFrac: 0.03 },
  dungeons: { ...DEFAULT_CONFIG.dungeons, [DUNGEON.id]: DUNGEON },
};
// a forfeit: floor(1150 * 0.07) = floor(80.50000000000001); floor(700 * 0.03) = 21; floor(300 * 0.03)
const GOLD = 80;
const PLAYER_XP = 21;
const HERO_XP = 9;
// a played loss of the same fight: floor(1150 * 0.37); floor(700 * 0.13)
const LOSS_GOLD = 425;
const LOSS_XP = 91;

function setup(tutorialDone = true) {
  const accounts = new InMemoryAccountRepository();
  const a: Account = createAccount("p1", NOW, CONFIG, referenceTeam());
  a.tutorialDone = tutorialDone;
  accounts.save(a);
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: CONFIG, officialScenes: NO_SCENES });
  return { manual: new ManualBattles(game), game, accounts, team: a.activeTeam };
}

function finished(s: ManualState) {
  if (s.status !== "finished") throw new Error(`not finished: ${s.status}`);
  return s;
}

describe("a PvE fight given up", () => {
  it("ends as a loss where it stands: nobody falls, no turn is played, the log closes on the battle's end", () => {
    const { manual, team } = setup();
    const { battleId, state } = manual.start("p1", DUNGEON.id, team);
    if (state.status !== "awaiting") throw new Error("the fight did not wait");
    const out = finished(manual.forfeit(battleId, "p1"));
    expect(out.result.outcome).toBe("lose");
    // the log the player was shown, then only the end - on the turn they gave up
    const log = out.result.log;
    expect(log.slice(0, state.log.length)).toEqual(state.log);
    expect(log.slice(state.log.length)).toEqual([{ type: "battle-end", turn: state.turn, outcome: "lose" }]);
    // every unit as it stood
    const hp = (us: Array<{ id: string; hp: number }>) => Object.fromEntries(us.map((u) => [u.id, u.hp]));
    expect(hp(out.result.finalState)).toEqual(hp([...state.allies, ...state.enemies]));
  });

  it("pays a quit's own share of the gold and XP - not a lost fight's - and nothing else, onto the account", () => {
    const { manual, accounts, team } = setup();
    const before = structuredClone(accounts.get("p1")!);
    const { battleId } = manual.start("p1", DUNGEON.id, team);
    const out = finished(manual.forfeit(battleId, "p1"));
    expect(out.rewards).toMatchObject({ outcome: "lose", rewards: { gold: GOLD, xp: PLAYER_XP, scrolls: 0, items: {} } });
    expect(out.rewards!.rewards.gear ?? []).toEqual([]);
    expect(out.rewards!.heroXp.map((h) => h.xp)).toEqual(team.map(() => HERO_XP));
    const after = accounts.get("p1")!;
    expect(after.gold - before.gold).toBe(GOLD);
    // no loot: this dungeon drops a scroll and ore on every win
    expect(after.inventory.scrolls).toBe(before.inventory.scrolls);
    expect(after.inventory.items).toEqual(before.inventory.items);
    // no clear, and the open-battle claim is gone with the settlement
    expect(after.dungeonWins?.[DUNGEON.id] ?? 0).toBe(before.dungeonWins?.[DUNGEON.id] ?? 0);
    expect((after.openBattles ?? []).some((b) => b.battleId === battleId)).toBe(false);
  });

  it("leaves a fight lost to the end at the loss's share: only the quit pays the smaller one", () => {
    const { manual, game, accounts, team } = setup();
    const gold = accounts.get("p1")!.gold;
    const { battleId } = manual.start("p1", DUNGEON.id, team);
    // the same settlement, as a fight that ends in a loss reaches it (no forfeit)
    const s = game.settleManualBattle({ accountId: "p1", dungeonId: DUNGEON.id, outcome: "lose", teamHeroInstanceIds: team, lootSeed: "x", energySpent: 6, battleId });
    expect([s.rewards.gold, s.rewards.xp]).toEqual([LOSS_GOLD, LOSS_XP]);
    expect(accounts.get("p1")!.gold - gold).toBe(LOSS_GOLD);
  });

  it("pays nothing inside the tutorial, as a lost fight there", () => {
    const { manual, accounts, team } = setup(false);
    const gold = accounts.get("p1")!.gold;
    const { battleId } = manual.start("p1", DUNGEON.id, team);
    const out = finished(manual.forfeit(battleId, "p1"));
    expect(out.rewards!.rewards.gold).toBe(0);
    expect(out.rewards!.rewards.xp).toBe(0);
    expect(accounts.get("p1")!.gold).toBe(gold);
  });

  it("is settled once: a second forfeit, a move or an auto step after it are refused, and pay nothing more", () => {
    const { manual, accounts, team } = setup();
    const { battleId, state } = manual.start("p1", DUNGEON.id, team);
    if (state.status !== "awaiting") throw new Error("the fight did not wait");
    manual.forfeit(battleId, "p1");
    const gold = accounts.get("p1")!.gold;
    const code = (f: () => unknown) => { try { f(); return null; } catch (e) { return (e as SubmitError).code; } };
    expect(code(() => manual.forfeit(battleId, "p1"))).toBe("BATTLE_OVER");
    expect(code(() => manual.submit(battleId, "p1", { skillId: state.availableSkills[0]!.id, targetId: state.enemies[0]!.id }))).toBe("BATTLE_OVER");
    expect(accounts.get("p1")!.gold).toBe(gold);
  });

  it("is only the owner's to give up", () => {
    const { manual, team } = setup();
    const { battleId } = manual.start("p1", DUNGEON.id, team);
    expect(() => manual.forfeit(battleId, "someone-else")).toThrow(SubmitError);
    expect(manual.state(battleId, "p1").status).toBe("awaiting");
  });

  it("is no skill a move can name", () => {
    const { manual, team } = setup();
    const { battleId, state } = manual.start("p1", DUNGEON.id, team);
    if (state.status !== "awaiting") throw new Error("the fight did not wait");
    expect(() => manual.submit(battleId, "p1", { skillId: FORFEIT_SKILL, targetId: state.enemies[0]!.id })).toThrow(/not available/);
    expect(manual.state(battleId, "p1").status).toBe("awaiting");
  });
});

// The route, on the wire.
vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
let dataDir: string;
let mod: typeof import("../../src/server/index");
beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "hc-forfeit-"));
  process.env.DATA_DIR = dataDir;
  mod = await import("../../src/server/index");
});
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

describe("POST /api/battles/:id/forfeit", () => {
  it("needs a session, and has a rate rule of its own", async () => {
    const res = await mod.app.request("/api/battles/x/forfeit", { method: "POST" });
    expect(res.status).toBe(401);
    expect(mod.WRITE_LIMITS.some((r) => r.match.test("/api/battles/abc/forfeit"))).toBe(true);
  });

  it("answers a battle the server does not have as BATTLE_LOST, as every battle route does", async () => {
    const g = await mod.app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } });
    const token = ((await g.json()) as { token: string }).token;
    const res = await mod.app.request("/api/battles/3f9a1c77-0d5e-4d1a-9c2b-1a2b3c4d5e6f/forfeit", { method: "POST", headers: { "x-session": token } });
    expect(((await res.json()) as { code?: string }).code).toBe("BATTLE_LOST");
  });
});
