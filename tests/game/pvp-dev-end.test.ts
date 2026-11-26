/**
 * The dev KILL / LOSE in PvP (the designer, 2026-10-12): end your own match
 * now as a win or a loss, to see its end screen. The routes exist on a
 * DEV_TOOLS server only (env-gates.test.ts pins them).
 *
 * The live match is the case worth testing: the engine's sentinels act from
 * the ACTOR's side, so on the opponent's turn the service must flip them - a
 * "win" pressed while the opponent is acting must still be the caller's win.
 * Both turns are tried for both outcomes.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { LivePvpService } from "../../src/game/pvp-live";
import { CasualPvpService, type CasualSettlement } from "../../src/game/pvp-casual";
import type { HeroInstance } from "../../src/game/types";

const NOW = 3_000_000;
const NO_PICK = { ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, live: { ...DEFAULT_CONFIG.pvp.live, pickMs: 0 } } };
const hero = (instanceId: string): HeroInstance => ({ instanceId, heroId: "mesna", level: 10, xp: 0, unlockedSpells: 3 });

function seed(accounts: InMemoryAccountRepository, id: string) {
  const a = createAccount(id, NOW, DEFAULT_CONFIG, [hero(`${id}-h1`)], id);
  a.activeTeam = [`${id}-h1`];
  a.tutorialDone = true;
  a.energy = 100;
  accounts.save(a);
}

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as { code?: string }).code; } return null; };

/** A live match, played on (auto moves) until it is `whose` turn from p1's side. */
function liveOn(whose: "mine" | "theirs") {
  const accounts = new InMemoryAccountRepository();
  seed(accounts, "p1");
  seed(accounts, "p2");
  const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock: { now: () => NOW }, config: NO_PICK });
  svc.joinQueue("p1");
  const id = svc.joinQueue("p2").match!.matchId;
  for (let i = 0; i < 50; i++) {
    const v = svc.poll("p1").match!;
    if (v.yourTurn === (whose === "mine")) return { svc, id };
    svc.autoAct(id, v.yourTurn ? "p1" : "p2");
  }
  throw new Error(`never reached ${whose} turn`);
}

describe("dev KILL / LOSE in a ranked match", () => {
  for (const whose of ["mine", "theirs"] as const) {
    for (const outcome of ["win", "lose"] as const) {
      it(`${outcome} pressed on ${whose} turn is the caller's ${outcome}`, () => {
        const { svc, id } = liveOn(whose);
        const view = svc.devEnd(id, "p1", outcome);
        expect(view.settlement?.outcome).toBe(outcome);
        expect(view.state!.status).toBe("finished");
        expect(svc.poll("p2").match!.settlement?.outcome).toBe(outcome === "win" ? "lose" : "win");
      });
    }
  }

});

describe("dev KILL / LOSE in a casual match", () => {
  const casual = () => {
    const accounts = new InMemoryAccountRepository();
    seed(accounts, "p1");
    const svc = new CasualPvpService({
      minigameReview: () => {}, arenaScenes: null,
      accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), clock: { now: () => NOW }, config: DEFAULT_CONFIG,
    });
    return { svc, id: svc.start("p1", "easy").matchId };
  };

  it("KILL wins it, and it settles like a played win", () => {
    const { svc, id } = casual();
    const view = svc.devEnd(id, "p1", "win");
    expect(view.state.status === "finished" && view.state.result.outcome).toBe("win");
    expect(view.state.rewards?.gold).toBeGreaterThan(0);
  });

  it("LOSE loses it, paying nothing", () => {
    const { svc, id } = casual();
    const view = svc.devEnd(id, "p1", "lose");
    expect(view.state.status === "finished" && view.state.result.outcome).toBe("lose");
    expect(view.state.rewards?.gold).toBe(0);
  });
});
