/**
 * A screen still building the fight does not lose it : at 1.5 s latency and 200 KB/s the client needed ~2 minutes
 * to build a ranked fight, and the server played three of the player's turns
 * by AI and settled the match against him before he saw it. Now a player who
 * has not said `loaded` has no turn taken for them until `loadGraceMs` after
 * the fight's start; the opponent sees them as loading; the grace is capped,
 * so a client that never says it is a stall of one minute, not of the match.
 */
import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { InMemoryAccountRepository } from "../../src/game/repository";
import { LivePvpService } from "../../src/game/pvp-live";
import type { HeroInstance } from "../../src/game/types";

const NOW = 1_000_000;
const CONFIG = { ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, live: { ...DEFAULT_CONFIG.pvp.live, pickMs: 0 }, minigame: { ...DEFAULT_CONFIG.pvp.minigame, enabled: false } } };
const LIVE = CONFIG.pvp.live;
const TURN = LIVE.turnTimeoutMs + LIVE.turnAllowance.capMs; // a turn's longest normal clock

function setup() {
  let t = NOW;
  const clock = { now: () => t, add: (ms: number) => (t += ms) };
  const accounts = new InMemoryAccountRepository();
  for (const id of ["p1", "p2"]) {
    const h: HeroInstance = { instanceId: `${id}-h1`, heroId: "mesna", level: 10, xp: 0, unlockedSpells: 1 } as HeroInstance;
    const a = createAccount(id, NOW, CONFIG, [h], id);
    a.activeTeam = [h.instanceId];
    a.tutorialDone = true;
    accounts.save(a);
  }
  const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock, config: CONFIG });
  svc.joinQueue("p1");
  const id = svc.joinQueue("p2").match!.matchId;
  const onTurn = () => (svc.poll("p1").match!.yourTurn ? "p1" : "p2");
  const other = (p: string) => (p === "p1" ? "p2" : "p1");
  const turnOf = () => svc.poll("p1").match!.state!;
  return { svc, clock, id, onTurn, other, turnOf };
}

describe("a screen still building the fight", () => {
  it("the number: 60 s from the fight's start", () => {
    expect(LIVE.loadGraceMs).toBe(60_000);
  });

  it("its turn is not taken by the AI inside the grace; the opponent sees it loading", () => {
    const s = setup();
    const slow = s.onTurn();
    s.svc.loaded(s.id, s.other(slow)); // the opponent's screen is up, the slow one's is not
    const before = s.turnOf();
    s.clock.add(TURN + 1); // past every normal clock
    const view = s.svc.poll(s.other(slow)).match!;
    expect(view.state!, "nothing was played for him").toEqual(before);
    expect(view.opponentMissedTurns).toBe(0);
    expect(view.opponentLoading).toBe(true);
    expect(s.svc.poll(slow).match!.opponentLoading, "the other screen is up").toBe(false);
  });

  it("once it says loaded, its turn gets a whole clock from then - and runs out normally after", () => {
    const s = setup();
    const slow = s.onTurn();
    s.svc.loaded(s.id, s.other(slow));
    s.clock.add(40_000);
    const loaded = s.svc.loaded(s.id, slow);
    expect(loaded.turnEndsInMs, "a full turn from now, not a clock run down while loading").toBeGreaterThanOrEqual(LIVE.turnTimeoutMs);
    expect(s.svc.poll(s.other(slow)).match!.opponentLoading).toBe(false);
    s.clock.add(TURN + 1);
    expect(s.svc.poll(s.other(slow)).match!.opponentMissedTurns, "the normal clock again").toBe(1);
  });

  it("the grace is capped: a screen that never says loaded has its turns taken from loadGraceMs on", () => {
    const s = setup();
    const slow = s.onTurn();
    s.svc.loaded(s.id, s.other(slow));
    s.clock.add(LIVE.loadGraceMs - 1);
    expect(s.svc.poll(s.other(slow)).match!.opponentMissedTurns).toBe(0);
    s.clock.add(2);
    const view = s.svc.poll(s.other(slow)).match!;
    expect(view.opponentMissedTurns).toBe(1);
    expect(view.opponentLoading, "past the grace it is just absent").toBe(false);
  });

  it("a player who loaded plays on the normal clock even while the opponent loads", () => {
    const s = setup();
    const fast = s.onTurn();
    s.svc.loaded(s.id, fast);
    s.clock.add(TURN + 1);
    expect(s.svc.poll(s.other(fast)).match!.opponentMissedTurns, "his own turn ran out").toBe(1);
  });
});
