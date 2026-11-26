/**
 * The ranked pick (docs/GAME-DESIGN.md, PvP; the designer, 2026-10-12)
 * and the queue bot, "Training Bot" (every server since 2026-10-28; its
 * matches are training).
 *
 * The pick: a ranked match opens in "picking" with no battle at all; each
 * player picks up to four of their OWN heroes; the fight starts when both lock
 * or at the deadline, where a missing pick is completed from the player's
 * favourites first. The opponent's pick is never shown before the fight.
 *
 * Team identity is read from the unit NAMES, and every test picks a hero that
 * is NOT on the player's active team: a fight fielding the active team (the
 * old behaviour) would pass a test that only looked at team size.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { InMemoryAccountRepository } from "../../src/game/repository";
import { LivePvpService, PICK_SIZE, type QueueBotConfig } from "../../src/game/pvp-live";
import { onLadder } from "../../src/game/accountKind";
import type { Account, HeroInstance } from "../../src/game/types";
import type { Clock } from "../../src/game/clock";

const NOW = 2_000_000;
const PICK_MS = DEFAULT_CONFIG.pvp.live.pickMs;
const IDS = Object.keys(DEFAULT_CONFIG.heroes);
const nameOf = (heroId: string) => DEFAULT_CONFIG.heroes[heroId]!.name;

const hero = (instanceId: string, heroId: string, favorite = false): HeroInstance => ({
  instanceId, heroId, level: 10, xp: 0, unlockedSpells: 3, ...(favorite ? { favorite: true } : {}),
});

function movableClock(start: number): Clock & { add(ms: number): void } {
  let t = start;
  return { now: () => t, add: (ms: number) => (t += ms) };
}

/** Five heroes of five different templates; the active team is the first one only. */
function seed(accounts: InMemoryAccountRepository, id: string, favourite: number | null = null): Account {
  const heroes = IDS.slice(0, 5).map((h, i) => hero(`${id}-h${i}`, h, i === favourite));
  const a = createAccount(id, NOW, DEFAULT_CONFIG, heroes, id);
  a.activeTeam = [`${id}-h0`];
  a.tutorialDone = true;
  accounts.save(a);
  return a;
}

function setup(queueBot: QueueBotConfig | null = null) {
  const accounts = new InMemoryAccountRepository();
  const clock = movableClock(NOW);
  const svc = new LivePvpService({ linked: () => false, minigameReview: () => {}, arenaScenes: null, accounts, clock, config: DEFAULT_CONFIG, queueBot });
  return { accounts, clock, svc };
}

const allyNames = (svc: LivePvpService, id: string) => {
  const m = svc.poll(id).match!;
  const state = m.state!;
  if (state.status !== "awaiting") throw new Error("expected a fight");
  return (m.youSide === "ally" ? state.allies : state.enemies).map((u) => u.name).sort();
};

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as { code?: string }).code; } return null; };

describe("the ranked pick", () => {
  it("opens with a pick and no battle; a move before it ends is refused", () => {
    const { accounts, svc } = setup();
    seed(accounts, "p1");
    seed(accounts, "p2");
    svc.joinQueue("p1");
    const m = svc.joinQueue("p2").match!;
    expect(m.phase).toBe("picking");
    expect(m.state).toBeNull();
    expect(m.pick).toMatchObject({ endsInMs: PICK_MS, size: PICK_SIZE, yours: [], locked: false, opponentLocked: false });
    expect(code(() => svc.act(m.matchId, "p2", { skillId: "x", targetId: "y" }))).toBe("PVP_PICKING");
  });

  it("fights with exactly the heroes both players locked", () => {
    const { accounts, svc } = setup();
    seed(accounts, "p1");
    seed(accounts, "p2");
    svc.joinQueue("p1");
    const id = svc.joinQueue("p2").match!.matchId;
    svc.pick(id, "p1", ["p1-h3", "p1-h4"], true);
    expect(svc.poll("p1").match!.phase).toBe("picking"); // waits for the other
    svc.pick(id, "p2", ["p2-h2"], true);
    expect(svc.poll("p1").match!.phase).toBe("fighting");
    expect(allyNames(svc, "p1")).toEqual([nameOf(IDS[3]!), nameOf(IDS[4]!)].sort());
    expect(allyNames(svc, "p2")).toEqual([nameOf(IDS[2]!)]);
  });

  it("at the deadline completes a pick from favourites first, keeping what was picked", () => {
    const { accounts, svc, clock } = setup();
    seed(accounts, "p1", 4); // the favourite is a hero off the active team
    seed(accounts, "p2");
    svc.joinQueue("p1");
    const id = svc.joinQueue("p2").match!.matchId;
    svc.pick(id, "p1", ["p1-h2"], false); // picked, not locked
    clock.add(PICK_MS);
    expect(svc.poll("p1").match!.phase).toBe("fighting");
    // In team order: what was picked, then the favourite, then the active
    // team - the roster's fill alone could bring the favourite in by chance,
    // but never straight after the kept pick and ahead of the active team.
    const m = svc.poll("p1").match!;
    const st = m.state!;
    if (st.status !== "awaiting") throw new Error("expected a fight");
    const names = (m.youSide === "ally" ? st.allies : st.enemies).map((u) => u.name);
    expect(names).toHaveLength(PICK_SIZE);
    expect(names.slice(0, 3)).toEqual([nameOf(IDS[2]!), nameOf(IDS[4]!), nameOf(IDS[0]!)]);
  });

  it("never shows the opponent's pick, only whether it is locked", () => {
    const { accounts, svc } = setup();
    seed(accounts, "p1");
    seed(accounts, "p2");
    svc.joinQueue("p1");
    const id = svc.joinQueue("p2").match!.matchId;
    svc.pick(id, "p1", ["p1-h1"], true);
    const theirs = svc.poll("p2").match!;
    expect(theirs.pick).toMatchObject({ yours: [], opponentLocked: true });
    expect(JSON.stringify(theirs)).not.toContain("p1-h1");
  });

  it("refuses a hero the player does not own, too many, an empty lock and a change after locking", () => {
    const { accounts, svc } = setup();
    seed(accounts, "p1");
    seed(accounts, "p2");
    svc.joinQueue("p1");
    const id = svc.joinQueue("p2").match!.matchId;
    expect(code(() => svc.pick(id, "p1", ["p2-h1"], false))).toBe("UNOWNED_HERO");
    expect(code(() => svc.pick(id, "p1", ["p1-h0", "p1-h1", "p1-h2", "p1-h3", "p1-h4"], false))).toBe("TEAM_TOO_LARGE");
    expect(code(() => svc.pick(id, "p1", [], true))).toBe("EMPTY_TEAM");
    svc.pick(id, "p1", ["p1-h1"], true);
    expect(code(() => svc.pick(id, "p1", ["p1-h2"], true))).toBe("PVP_PICK_LOCKED");
  });
});

describe("the queue bot", () => {
  const BOT: QueueBotConfig = { afterMs: 6_000, pickDelayMs: 4_000, moveDelayMs: 2_000 };

  /** A lone p1 with four heroes against the bot (their copy), played out on auto to its result. */
  function playBotMatch(prep?: (a: Account) => void) {
    const { accounts, svc, clock } = setup(BOT);
    const p1 = seed(accounts, "p1");
    const four = ["p1-h0", "p1-h1", "p1-h2", "p1-h3"];
    p1.activeTeam = four; // a fight long enough for minTurnsForReward
    p1.pvpRating = 777; // this file's own number: only the account could have it
    p1.arenaPoints = 13;
    p1.gold = 4321; // likewise: a ranked win would add to it
    prep?.(p1);
    accounts.save(p1);
    svc.joinQueue("p1");
    clock.add(BOT.afterMs);
    const id = svc.poll("p1").match!.matchId;
    svc.pick(id, "p1", four, true);
    clock.add(BOT.pickDelayMs);
    let view = svc.poll("p1").match!;
    for (let i = 0; i < 4000 && !view.settlement; i++) {
      if (view.yourTurn) view = svc.autoAct(id, "p1") ?? view;
      clock.add(BOT.moveDelayMs);
      view = svc.poll("p1").match!;
    }
    if (view.state?.status !== "finished") throw new Error("the match did not finish by play");
    expect(view.state.result.turns).toBeGreaterThanOrEqual(DEFAULT_CONFIG.pvp.live.minTurnsForReward);
    return { view, account: accounts.get("p1")!, clock };
  }

  it("without one (null) a lone player keeps waiting", () => {
    const { accounts, svc, clock } = setup(null);
    seed(accounts, "p1");
    svc.joinQueue("p1");
    for (let i = 0; i < 6; i++) {
      clock.add(10_000); // polling inside the stale window, a minute in all
      expect(svc.poll("p1").status).toBe("queued");
    }
  });

  it("takes a lone player after afterMs, locks its pick a beat in, and is never on the ladder", () => {
    const { accounts, svc, clock } = setup(BOT);
    seed(accounts, "p1");
    svc.joinQueue("p1");
    clock.add(BOT.afterMs - 1000);
    expect(svc.poll("p1").status).toBe("queued");
    clock.add(1000);
    const m = svc.poll("p1").match!;
    expect(m.opponentName).toBe("Training Bot");
    expect(m.phase).toBe("picking");
    expect(m.pick!.opponentLocked).toBe(false);
    clock.add(BOT.pickDelayMs);
    expect(svc.poll("p1").match!.pick!.opponentLocked).toBe(true);
    expect(onLadder(accounts.get(m.opponentId)!)).toBe(false);
  });

  // The designer, 2026-10-28: "the Training Bot plays with the team from the
  // player's pick (a mirror of the pick), not with the active team". p1's
  // active team is h0 alone; the pick is two heroes off it.
  it("fields a mirror of the player's PICK - not the active team - without gear", () => {
    const { accounts, svc, clock } = setup(BOT);
    const p1 = seed(accounts, "p1");
    p1.heroes[2]!.equipped = { weapon: "g-1" };
    accounts.save(p1);
    svc.joinQueue("p1");
    clock.add(BOT.afterMs);
    const m = svc.poll("p1").match!;
    clock.add(BOT.pickDelayMs); // the bot locks first, before the player picks
    svc.pick(m.matchId, "p1", ["p1-h3", "p1-h2"], true);
    const view = svc.poll("p1").match!;
    const state = view.state!;
    if (state.status !== "awaiting") throw new Error("expected a fight");
    const mine = (view.youSide === "ally" ? state.allies : state.enemies).map((u) => u.name).sort();
    const bots = (view.youSide === "ally" ? state.enemies : state.allies).map((u) => u.name).sort();
    expect(mine).toEqual([nameOf(IDS[2]!), nameOf(IDS[3]!)].sort());
    expect(bots).toEqual(mine);
    expect(bots).not.toContain(nameOf(IDS[0]!)); // the active team's hero
    const bot = accounts.get(m.opponentId)!;
    expect(bot.heroes.map((h) => h.heroId)).toEqual([IDS[3], IDS[2]]);
    expect(bot.heroes.every((h) => Object.keys(h.equipped ?? {}).length === 0)).toBe(true);
  });

  it("mirrors a pick the deadline completed, the same completion the player fights with", () => {
    const { accounts, svc, clock } = setup(BOT);
    seed(accounts, "p1", 4);
    svc.joinQueue("p1");
    clock.add(BOT.afterMs);
    const m = svc.poll("p1").match!;
    svc.pick(m.matchId, "p1", ["p1-h1"], false);
    clock.add(PICK_MS);
    const view = svc.poll("p1").match!;
    const state = view.state!;
    if (state.status !== "awaiting") throw new Error("expected a fight");
    const mine = (view.youSide === "ally" ? state.allies : state.enemies).map((u) => u.name).sort();
    const bots = (view.youSide === "ally" ? state.enemies : state.allies).map((u) => u.name).sort();
    expect(mine.length).toBe(PICK_SIZE);
    expect(bots).toEqual(mine);
  });

  it("plays its own turns, and a match against it reaches a result", () => {
    const { accounts, svc, clock } = setup(BOT);
    seed(accounts, "p1");
    svc.joinQueue("p1");
    clock.add(BOT.afterMs);
    const id = svc.poll("p1").match!.matchId;
    svc.pick(id, "p1", ["p1-h0"], true);
    clock.add(BOT.pickDelayMs);
    let view = svc.poll("p1").match!;
    expect(view.phase).toBe("fighting");
    for (let i = 0; i < 4000 && !view.settlement; i++) {
      if (view.yourTurn) view = svc.autoAct(id, "p1") ?? view;
      clock.add(BOT.moveDelayMs);
      view = svc.poll("p1").match!;
    }
    expect(view.settlement, "the match ended").toBeTruthy();
    expect(view.state!.status).toBe("finished"); // decided by play, not by an absence
  });

  it("is training: no Elo, Gold or Arena Points either way, and it says so", () => {
    const { view, account } = playBotMatch();
    const s = view.settlement!;
    expect(s.outcome === "win" || s.outcome === "lose", `decided, not ${s.outcome}`).toBe(true);
    expect(s).toMatchObject({ ratingBefore: 777, ratingAfter: 777, gold: 0, points: 0, unrewarded: "training" });
    expect(account.pvpRating).toBe(777);
    expect(account.arenaPoints).toBe(13);
    expect(account.gold).toBe(4321);
    expect(account.pvpWins + account.pvpLosses).toBe(0);
  });

  it("a win over it pays nothing even where a ranked win would (a long match)", () => {
    // Every seed this file plays: find one the player wins, so "win" is what
    // is tested - a loss pays nothing anyway.
    for (let n = 0; n < 12; n++) {
      const { view, account } = playBotMatch((a) => { a.runCounter = n; });
      if (view.settlement!.outcome !== "win") continue;
      expect(view.settlement).toMatchObject({ ratingAfter: 777, gold: 0, points: 0, unrewarded: "training" });
      expect(account.gold).toBe(4321);
      expect(account.rankedGoldToday ?? 0).toBe(0);
      return;
    }
    throw new Error("no seed won against the bot");
  });

  it("counts for the PvP quests, as casual does", () => {
    const { view, account } = playBotMatch();
    const won = view.settlement!.outcome === "win";
    expect(account.dailyQuests["daily-pvp-1"]?.progress).toBe(1);
    expect(account.weeklyQuests["weekly-win-pvp-5"]?.progress ?? 0).toBe(won ? 1 : 0);
  });
});
