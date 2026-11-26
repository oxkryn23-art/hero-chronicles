/**
 * Coming back into a running fight (2026-11-10): what the server hands a
 * window that lost the fight - a reload, a closed tab, a lost connection -
 * is the server's own state, and coming back changes nothing in the fight:
 * not the turn clock, not the missed-turn count, not the pay.
 *
 * The opponent of a player who went away sees it (`opponentAway`) with the
 * countdown to the forfeit the server already had (`matchStaleMs` since they
 * were last heard from; three turns the AI took for them in a row end it
 * sooner). Both rules were there before; these tests write them down.
 */
import { describe, expect, it } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { LivePvpService, type LiveMatchView } from "../../src/game/pvp-live";
import { CasualPvpService } from "../../src/game/pvp-casual";
import { ManualBattles } from "../../src/server/manual";
import { SubmitError } from "../../src/server/sessions";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { fixedClock, type Clock } from "../../src/game/clock";
import type { GameConfig } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";
import { withMinigames } from "./minigamesOn.fixture";

const NOW = 1_000_000;
const CONFIG: GameConfig = { ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, live: { ...DEFAULT_CONFIG.pvp.live, pickMs: 0 } } };
const LIVE = CONFIG.pvp.live;

function movableClock(start: number): Clock & { add(ms: number): void } {
  let t = start;
  return { now: () => t, add: (ms) => (t += ms) };
}

function seed(accounts: InMemoryAccountRepository, id: string) {
  const heroes = ["mesna", "lena"].map((h, i) => ({ instanceId: `${id}-h${i}`, heroId: h, level: 12, xp: 0, unlockedSpells: 1 }));
  const a = createAccount(id, NOW, CONFIG, heroes, id);
  a.activeTeam = heroes.map((h) => h.instanceId);
  a.energy = 100;
  a.tutorialDone = true;
  accounts.save(a);
}

function ranked(config: GameConfig = CONFIG) {
  const accounts = new InMemoryAccountRepository();
  const clock = movableClock(NOW);
  seed(accounts, "p1");
  seed(accounts, "p2");
  const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock, config });
  svc.joinQueue("p1");
  svc.joinQueue("p2");
  const id = svc.poll("p1").match!.matchId;
  // Both screens have built the fight: the time to load is pvp-load-grace.test.ts's.
  for (const p of ["p1", "p2"]) svc.loaded(id, p);
  return { accounts, clock, svc, id };
}

const onTurn = (svc: LivePvpService) => (svc.poll("p1").match!.yourTurn ? "p1" : "p2");
const offTurn = (svc: LivePvpService) => (onTurn(svc) === "p1" ? "p2" : "p1");

function play(svc: LivePvpService, id: string, who: string): LiveMatchView {
  const v = svc.poll(who).match!;
  const s = v.state!;
  if (s.status !== "awaiting") throw new Error("expected awaiting");
  const foes = s.actorSide === "ally" ? s.enemies : s.allies;
  return svc.act(id, who, { skillId: s.availableSkills[0]!.id, targetId: foes.find((u) => u.alive)!.id });
}

describe("live PvP: back into the match", () => {
  it("hands back the server's own match - the same state for the player on turn and the one waiting (F5 on the opponent's turn)", () => {
    const { svc, id } = ranked();
    const waiting = offTurn(svc);
    const back = svc.openFor(waiting)!;
    expect(back.matchId).toBe(id);
    expect(back.yourTurn).toBe(false);
    // One fight, one state: the waiting player's rejoin shows exactly what the player on turn is looking at.
    expect(back.state).toEqual(svc.poll(onTurn(svc)).match!.state);
  });

  it("does not wind the turn clock back: a reconnect keeps the deadline the server set", () => {
    const { svc, clock } = ranked();
    const p = onTurn(svc);
    const first = svc.poll(p).match!.turnEndsInMs;
    clock.add(7_000); // the reload
    const back = svc.openFor(p)!;
    expect(back.turnEndsInMs).toBe(first - 7_000);
  });

  it("does not wipe the missed turns: only a real move does", () => {
    const { svc, clock, id } = ranked();
    const gone = onTurn(svc);
    const other = gone === "p1" ? "p2" : "p1";
    // `gone` lets a turn run out (the AI takes it), the other keeps polling.
    clock.add(LIVE.turnTimeoutMs + LIVE.turnAllowance.capMs + 1);
    const seenByOther = svc.poll(other).match!;
    expect(seenByOther.opponentMissedTurns).toBe(1);
    expect(seenByOther.missedTurnsBeforeForfeit).toBe(LIVE.autoTurnsBeforeForfeit);
    // Coming back is not a move: the count stands.
    svc.openFor(gone);
    expect(svc.poll(other).match!.opponentMissedTurns).toBe(1);
    // A real move clears it.
    for (let i = 0; i < 20 && onTurn(svc) !== gone; i++) play(svc, id, other);
    play(svc, id, gone);
    expect(svc.poll(other).match!.opponentMissedTurns).toBe(0);
  });

  it("shows the opponent away after awayAfterMs, with the countdown to the forfeit, and settles it at matchStaleMs", () => {
    const { svc, clock, accounts } = ranked();
    // Only p1 keeps polling, a poll at a time well under the turn clock - p2 is gone.
    clock.add(LIVE.awayAfterMs - 1);
    const here = svc.poll("p1").match!;
    expect(here.opponentAway).toBe(false);
    expect(here.opponentForfeitInMs).toBeNull();
    clock.add(2);
    const away = svc.poll("p1").match!;
    expect(away.opponentAway).toBe(true);
    expect(away.opponentForfeitInMs).toBe(LIVE.matchStaleMs - (LIVE.awayAfterMs + 1));

    // p2 comes back in time: no longer away, the countdown gone.
    svc.openFor("p2");
    expect(svc.poll("p1").match!.opponentAway).toBe(false);

    // p2 goes again and stays gone past matchStaleMs: p1 wins it, once.
    for (let t = 0; t <= LIVE.matchStaleMs; t += 5_000) {
      clock.add(5_000);
      if (svc.poll("p1").match!.settlement) break;
    }
    const done = svc.poll("p1").match!;
    expect(done.settlement?.outcome).toBe("win");
    const paid = JSON.stringify([accounts.get("p1"), accounts.get("p2")]);
    // Settled: nothing to come back to for either, and asking pays nothing more.
    expect(svc.openFor("p2")).toBeNull();
    expect(svc.openFor("p1")).toBeNull();
    expect(svc.joinQueue("p2").status, "a press after it is a new queue, not the old match").toBe("queued");
    svc.leaveQueue("p2");
    expect(JSON.stringify([accounts.get("p1"), accounts.get("p2")])).toBe(paid);
  });

  it("brings back a minigame that is running (F5 during a minigame)", () => {
    const { svc, clock, id } = ranked(withMinigames(CONFIG)); // off in the game, on for this (minigamesOn.fixture.ts)
    let v: LiveMatchView | null = null;
    for (let i = 0; i < 300; i++) {
      const s = svc.poll("p1").match!.state!;
      if (s.status !== "awaiting") { v = svc.poll("p1").match!; break; }
      play(svc, id, onTurn(svc));
      clock.add(500);
    }
    expect(v?.state?.status).toBe("minigame");
    const back = svc.openFor("p2")!;
    expect(back.state!.status).toBe("minigame");
    expect(back.minigame).not.toBeNull();
    expect(back.minigame!.n).toBe(v!.minigame!.n);
  });
});

describe("casual: back into the match", () => {
  function casual() {
    const accounts = new InMemoryAccountRepository();
    seed(accounts, "c1");
    const config = { ...CONFIG, pvp: { ...CONFIG.pvp, minigame: { ...CONFIG.pvp.minigame, enabled: false } } };
    const svc = new CasualPvpService({ accounts, idempotency: new InMemoryIdempotencyStore(), clock: fixedClock(NOW), config, arenaScenes: null, minigameReview: () => {} });
    return { accounts, svc };
  }

  it("the newest unsettled match, its own state; nothing once it is over; paid once", () => {
    const { accounts, svc } = casual();
    const older = svc.start("c1", "easy");
    svc.forfeit(older.matchId, "c1");
    const m = svc.start("c1", "easy");
    const energy = accounts.get("c1")!.energy;
    const back = svc.openFor("c1")!;
    expect(back.matchId).toBe(m.matchId);
    expect(back.state).toEqual(svc.state(m.matchId, "c1").state);
    expect(accounts.get("c1")!.energy, "coming back spends nothing").toBe(energy);

    for (let i = 0; i < 500; i++) {
      const s = svc.state(m.matchId, "c1").state;
      if (s.status !== "awaiting") break;
      svc.act(m.matchId, "c1", { skillId: s.availableSkills[0]!.id, targetId: s.enemies.find((u) => u.alive)!.id });
    }
    expect(svc.state(m.matchId, "c1").state.status).toBe("finished");
    const gold = accounts.get("c1")!.gold;
    expect(svc.openFor("c1")).toBeNull();
    expect(accounts.get("c1")!.gold).toBe(gold);
  });
});

describe("PvE: back into the battle, or dropped with its energy back", () => {
  function pve(tutorialDone = true) {
    const accounts = new InMemoryAccountRepository();
    const a = createAccount("v1", NOW, CONFIG, referenceTeam());
    a.tutorialDone = tutorialDone;
    accounts.save(a);
    const idempotency = new InMemoryIdempotencyStore<unknown>();
    const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency, clock: fixedClock(NOW), config: CONFIG, officialScenes: NO_SCENES });
    return { manual: new ManualBattles(game, { idempotency }), accounts, team: a.activeTeam };
  }

  it("openFor is the newest unsettled battle with the server's state; a finished one is not offered", () => {
    const { manual, team } = pve();
    manual.start("v1", "nelychbo-1", team);
    const { battleId } = manual.start("v1", "nelychbo-1", team);
    const back = manual.openFor("v1")!;
    expect(back.battleId).toBe(battleId);
    expect(back.state).toEqual(manual.state(battleId, "v1"));
    manual.forfeit(battleId, "v1");
    // the older one is still being fought
    expect(manual.openFor("v1")!.battleId).not.toBe(battleId);
    expect(manual.openFor("nobody")).toBeNull();
  });

  it("abandonOpen gives the energy back once, and the battle can never pay", () => {
    const { manual, accounts, team } = pve(false);
    const before = accounts.get("v1")!.energy;
    const { battleId } = manual.start("v1", "nelychbo-1", team);
    const spent = before - accounts.get("v1")!.energy;
    expect(spent).toBeGreaterThan(0);
    expect(manual.abandonOpen("v1")).toBe(1);
    expect(accounts.get("v1")!.energy).toBe(before);
    expect(accounts.get("v1")!.openBattles ?? []).toEqual([]);
    expect(() => manual.state(battleId, "v1")).toThrow(SubmitError);
    // Again: nothing left to drop, nothing paid twice.
    expect(manual.abandonOpen("v1")).toBe(0);
    expect(accounts.get("v1")!.energy).toBe(before);
  });

  it("abandonOpen leaves a settled battle alone", () => {
    const { manual, accounts, team } = pve(false);
    const { battleId } = manual.start("v1", "nelychbo-1", team);
    manual.forfeit(battleId, "v1");
    const energy = accounts.get("v1")!.energy;
    expect(manual.abandonOpen("v1")).toBe(0);
    expect(accounts.get("v1")!.energy).toBe(energy);
  });
});
