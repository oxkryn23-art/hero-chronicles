/**
 * The launch event, the Champion's Trial (src/game/trial.ts, trialTeams.ts,
 * trialAgent.ts and its matches in pvp-live.ts).
 *
 * The teams are proved to come from the DRAW and from nothing of the player:
 * every player here owns no hero at all, which no ranked fight could field,
 * and still fights with the drawn four. The Agent is proved to decide from
 * the view alone. The ladder's every "pays nothing" reason has its own test.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import { InMemoryAccountRepository } from "../../src/game/repository";
import { LivePvpService, type LiveMatchView } from "../../src/game/pvp-live";
import { drawTrialTeams, isTrialShape, trialPool } from "../../src/game/trialTeams";
import { agentMove, rankMoves } from "../../src/game/trialAgent";
import { TrialService, TrialStore, type TrialMatchResult } from "../../src/game/trial";
import { pvpFightRules } from "../../src/game/pvpFight";
import { NotificationStore } from "../../src/game/notify";
import { resolveManual, validTargetsFor, type ManualAwaiting, type ManualFinished } from "../../src/engine/manual";
import type { Clock } from "../../src/game/clock";
import type { GameConfig } from "../../src/game/types";

const NOW = Date.UTC(2026, 10, 1, 12);
const DAY = 86_400_000;
const config: GameConfig = { ...DEFAULT_CONFIG, seedSalt: "trial-test" };

function movableClock(start: number): Clock & { add(ms: number): void } {
  let t = start;
  return { now: () => t, add: (ms: number) => (t += ms) };
}

const code = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as { code?: string }).code; } return null; };

/** A player who owns nothing: no hero, no gear. */
function player(accounts: InMemoryAccountRepository, id: string) {
  const a = createAccount(id, NOW, config, [], id);
  a.tutorialDone = true;
  accounts.save(a);
  return a;
}

function setup(opts: { linked?: (a: string, b: string) => boolean; cfg?: GameConfig } = {}) {
  const cfg = opts.cfg ?? config;
  const accounts = new InMemoryAccountRepository();
  const clock = movableClock(NOW);
  const store = new TrialStore();
  const notify = new NotificationStore(50);
  const activity: Array<{ id: string; what: string; detail: Record<string, unknown> }> = [];
  const linked = opts.linked ?? (() => false);
  const trial = new TrialService({
    store, accounts, clock, config: cfg, notify, linked,
    activity: (id, e) => activity.push({ id, what: e.what, detail: e.detail }),
  });
  const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock, config: cfg });
  svc.setTrial({ requireOpen: (id) => trial.requireOpen(id), settle: (r) => trial.settle(r), linked });
  trial.adminStart({});
  return { accounts, clock, store, trial, svc, notify, activity };
}

/** Play a fight out: the player takes the best-ranked move on each of their turns; the Agent plays itself. */
function playOut(s: ReturnType<typeof setup>, id: string, matchId: string): LiveMatchView {
  for (let guard = 0; guard < 3000; guard++) {
    const m = s.svc.poll(id).match!;
    if (m.settlement) return m;
    const state = m.state;
    if (m.phase === "fighting" && state?.status === "awaiting" && m.yourTurn) {
      const move = rankMoves(state as ManualAwaiting)[0]!.action;
      s.svc.act(matchId, id, move);
      continue;
    }
    if (m.minigame) {
      s.clock.add(1000);
      continue;
    }
    s.clock.add(500);
  }
  throw new Error("the match never ended");
}

describe("the trial's teams", () => {
  it("are the same for the same seed and change with it", () => {
    const a = drawTrialTeams(config, "seed-1");
    const b = drawTrialTeams(config, "seed-1");
    const c = drawTrialTeams(config, "seed-2");
    expect(b.sides.map((s) => s.heroIds)).toEqual(a.sides.map((s) => s.heroIds));
    expect(c.sides.map((s) => s.heroIds)).not.toEqual(a.sides.map((s) => s.heroIds));
  });

  it("give both sides one shape: every slot's hero has the same HP, ATK, DEF and SPD, with eight different heroes", () => {
    for (let i = 0; i < 60; i++) {
      const d = drawTrialTeams(config, `shape-${i}`);
      expect(d.shape).toHaveLength(4);
      expect(isTrialShape(d.shape.map((s) => s.cls))).toBe(true);
      expect(new Set([...d.sides[0].heroIds, ...d.sides[1].heroIds]).size).toBe(8);
      d.shape.forEach((slot, j) => {
        for (const side of d.sides) {
          const t = config.heroes[side.heroIds[j]!]!;
          expect([t.class, t.rarity]).toEqual([slot.cls, slot.rarity]);
        }
        const core = (k: number) => {
          const { hp, atk, def, spd } = d.sides[k]!.team[j]!.stats;
          return { hp, atk, def, spd };
        };
        expect(core(1)).toEqual(core(0));
      });
    }
  });

  it("always deal damage: no shape has two clerics, one class only, or three of a class", () => {
    expect(isTrialShape(["cleric", "cleric", "mage", "hunter"])).toBe(false);
    expect(isTrialShape(["hunter", "hunter", "hunter", "hunter"])).toBe(false);
    expect(isTrialShape(["mage", "mage", "mage", "cleric"])).toBe(false);
    expect(isTrialShape(["cleric", "mage", "hunter", "warrior"])).toBe(true);
  });

  it("field only heroes that wear gear, at the level cap, every spell open, with legendary gear on", () => {
    const classless = Object.values(config.heroes).filter((t) => !t.class).map((t) => t.id);
    expect(classless.length).toBeGreaterThan(0);
    for (const ids of trialPool(config).values()) for (const id of ids) expect(classless).not.toContain(id);
    const d = drawTrialTeams(config, "geared");
    const t = config.heroes[d.sides[0].heroIds[0]!]!;
    // The engine's numbers include the gear: more than the bare level-cap block.
    const bare = drawTrialTeams({ ...config, gear: { ...config.gear, slotCountByRarity: { common: 0, rare: 0, epic: 0, legendary: 0, mythical: 0 }, weaponBaseDamage: { common: 0, rare: 0, epic: 0, legendary: 0, mythical: 0 } } }, "geared");
    expect(d.sides[0].team[0]!.stats.atk).toBeGreaterThan(bare.sides[0].team[0]!.stats.atk);
    expect(d.sides[0].team[0]!.skills).toHaveLength(t.skills.length);
    expect(d.level).toBe(config.heroLevel.maxLevel);
  });
});

describe("the Agent", () => {
  function awaitingFor(seed: string): { state: ManualAwaiting; input: ReturnType<typeof inputOf> } {
    const input = inputOf(seed);
    const state = resolveManual(input, [], { controlled: ["ally", "enemy"] });
    if (state.status !== "awaiting") throw new Error("expected a turn");
    return { state, input };
  }
  function inputOf(seed: string) {
    const d = drawTrialTeams(config, seed);
    return { allies: d.sides[0].team, enemies: d.sides[1].team, seed, ...pvpFightRules(config) };
  }

  it("decides from the view alone, the same move for the same view and seed, and always a legal one", () => {
    for (let i = 0; i < 20; i++) {
      const { state } = awaitingFor(`agent-${i}`);
      const level = config.trial.agents.veteran;
      const move = agentMove(state, level, `s-${i}`)!;
      expect(agentMove(structuredClone(state), level, `s-${i}`)).toEqual(move);
      const skill = state.availableSkills.find((s) => s.id === move.skillId)!;
      expect(validTargetsFor(state, skill)).toContain(move.targetId);
    }
  });

  it("takes a kill it is sure of over more damage elsewhere", () => {
    const { state } = awaitingFor("kill");
    const mineSide = state.actorSide;
    const foes = mineSide === "ally" ? state.enemies : state.allies;
    const weak = foes[1]!;
    // The weak foe stands at 1 HP: every damaging preview on it kills.
    const view: ManualAwaiting = structuredClone(state);
    const target = (mineSide === "ally" ? view.enemies : view.allies).find((u) => u.id === weak.id)!;
    target.hp = 1;
    for (const bySkill of Object.values(view.damagePreview)) {
      const hits = bySkill[weak.id];
      if (hits?.[weak.id]) hits[weak.id] = { ...hits[weak.id]!, kills: true };
    }
    const best = rankMoves(view)[0]!.action;
    expect(best.targetId).toBe(weak.id);
  });

  it("plays its worse moves about as often as its level says, from its own seed", () => {
    const { state } = awaitingFor("mistakes");
    const best = rankMoves(state)[0]!.action;
    const off = (pct: number) => {
      let n = 0;
      for (let i = 0; i < 400; i++) if (JSON.stringify(agentMove(state, { mistakePct: pct }, `m-${i}`)) !== JSON.stringify(best)) n++;
      return n / 400;
    };
    expect(off(0)).toBe(0);
    expect(off(45)).toBeGreaterThan(0.3);
    expect(off(45)).toBeLessThan(0.6);
  });

  it("is harder at each level against the same player (a fixed sample of the simulation)", () => {
    const wins = (difficulty: "apprentice" | "champion") => {
      let agent = 0;
      // 40 seeds: on 10 the two levels tied 1 to 1 once Memfis's line became
      // warriors (2026-11-02), while 200 seeds of tools/trial_sim still read
      // 15.5 % to 50.5 % - the sample was too small to tell them apart
      for (let i = 0; i < 40; i++) {
        const input = inputOf(`lvl-${i}`);
        const actions = [];
        for (let g = 0; g < 2000; g++) {
          const st = resolveManual(input, actions, { controlled: ["ally", "enemy"] });
          if (st.status === "finished") {
            if (st.result.outcome === "lose") agent++;
            break;
          }
          // The Agent plays the enemy side; the player plays the Agent's own best (a careful player).
          actions.push(st.actorSide === "enemy" ? agentMove(st, config.trial.agents[difficulty], `${i}:${actions.length}`)! : rankMoves(st)[0]!.action);
        }
      }
      return agent;
    };
    expect(wins("champion")).toBeGreaterThan(wins("apprentice"));
  }, 120_000);
});

describe("a trial match", () => {
  it("against the Agent: a player with no hero at all fights the drawn four, after a preview of both", () => {
    const s = setup();
    player(s.accounts, "p1");
    const q = s.svc.challengeAgent("p1", "apprentice");
    const m = q.match!;
    expect(m.kind).toBe("trial");
    expect(m.phase).toBe("picking");
    expect(m.trial).toMatchObject({ mode: "agent", difficulty: "apprentice", portrait: config.trial.agents.apprentice.portrait });
    expect(m.opponentName).toBe(config.trial.agents.apprentice.name);
    expect(m.trial!.yours).toHaveLength(4);
    expect(m.trial!.theirs).toHaveLength(4);
    expect(m.trial!.yours[0]!.skills.length).toBeGreaterThan(0);
    expect(code(() => s.svc.pick(m.matchId, "p1", [], true))).toBe("PVP_NOT_TRIAL");

    const fighting = s.svc.trialReady(m.matchId, "p1");
    expect(fighting.phase).toBe("fighting");
    const st = fighting.state!;
    if (st.status !== "awaiting") throw new Error("expected a fight");
    const drawnNames = m.trial!.yours.map((h) => h.name).sort();
    expect((fighting.youSide === "ally" ? st.allies : st.enemies).map((u) => u.name).sort()).toEqual(drawnNames);
  });

  it("starts by itself when the preview runs out", () => {
    const s = setup();
    player(s.accounts, "p1");
    const m = s.svc.challengeAgent("p1", "veteran").match!;
    s.clock.add(config.trial.previewMs + 1);
    expect(s.svc.poll("p1").match!.phase).toBe("fighting");
    expect(m.matchId).toBeTruthy();
  });

  it("is played to the end: the Agent takes its own turns, the result names the points and the ladder has them", () => {
    const s = setup();
    player(s.accounts, "p1");
    const m = s.svc.challengeAgent("p1", "apprentice").match!;
    s.svc.trialReady(m.matchId, "p1");
    const end = playOut(s, "p1", m.matchId);
    const t = end.settlement!.trial!;
    expect(t).toBeDefined();
    expect(t.outcome).toBe(end.settlement!.outcome);
    expect(["battle", "hp"]).toContain(t.decidedBy);
    const row = s.trial.ladder().find((r) => r.accountId === "p1")!;
    expect(row.points).toBe(t.points);
    expect(end.settlement!.ratingAfter).toBe(end.settlement!.ratingBefore); // no Elo moves
    expect(s.activity.some((a) => a.id === "p1" && a.what.includes("Trial"))).toBe(true);
  }, 120_000);

  // At the cap with legendary gear DEF stood ~10x DEF_CONST: a cast took a
  // median ~2.8 % of a hero's HP and a match ~210 unit-turns.
  // Eighteen matches, six at each Agent level: the
  // Agent's mistakes are seeded from the match id, so one match is a sample,
  // and eighteen part the settings cleanly (tools/draw_sim/pace.ts: a median
  // ~70 unit-turns at config.pvp.pace, 200+ with no pace at all).
  // Inverse: red at a pace of 1 / 1.
  it("is a real fight on the server: both sides hurt from the first cast, and it ends with a winner in about seventy unit-turns", () => {
    const s = setup();
    player(s.accounts, "p1");
    const casts: number[] = [];
    const firsts: number[] = [];
    const turns: number[] = [];
    for (const difficulty of ["apprentice", "veteran", "champion"] as const) {
      for (let n = 0; n < 6; n++) {
        const m = s.svc.challengeAgent("p1", difficulty).match!;
        s.svc.trialReady(m.matchId, "p1");
        const { result } = playOut(s, "p1", m.matchId).state as ManualFinished;
        expect(result.outcome, difficulty).not.toBe("draw");
        turns.push(result.turns);
        const maxHp = new Map(result.finalState.map((u) => [u.id, u.maxHp]));
        const sideOf = new Map(result.finalState.map((u) => [u.id, u.side]));
        // Every cast's take on each target it hurt, as a share of that
        // target's max HP, and each side's first such take.
        const first: Partial<Record<"ally" | "enemy", number>> = {};
        let caster = "";
        let cast = new Map<string, number>();
        const flush = () => {
          for (const [target, amount] of cast) {
            const share = amount / maxHp.get(target)!;
            casts.push(share);
            first[sideOf.get(caster)!] ??= share;
          }
          cast = new Map();
        };
        for (const e of result.log) {
          if (e.type === "skill-used") {
            flush();
            caster = e.sourceId;
          }
          if (e.type === "damage" && !e.overkill && e.sourceId === caster) cast.set(e.targetId, (cast.get(e.targetId) ?? 0) + e.amount);
        }
        flush();
        // Both sides hurt somebody.
        expect(first.ally, difficulty).toBeGreaterThan(0);
        expect(first.enemy, difficulty).toBeGreaterThan(0);
        firsts.push(first.ally!, first.enemy!);
      }
    }
    const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;
    expect(median(casts)).toBeGreaterThan(0.038);
    expect(median(firsts)).toBeGreaterThan(0.05);
    expect(median(turns)).toBeLessThanOrEqual(100);
  }, 300_000);

  // The Arena's own rules (pvpFight.ts): a cap of this file's own, far under
  // the config's, can only have come from config.pvp.fight - and the fight
  // that reaches it is decided by the HP left, never left a draw.
  it("is fought under the Arena's rules: at the cap the HP left decides, and the result says so", () => {
    const cfg: GameConfig = { ...config, pvp: { ...config.pvp, fight: { maxTurns: 24, suddenDeath: { afterTurns: 12, damageStepPct: 10, healPct: 50 } } } };
    const s = setup({ cfg });
    player(s.accounts, "p1");
    const m = s.svc.challengeAgent("p1", "champion").match!;
    s.svc.trialReady(m.matchId, "p1");
    const end = playOut(s, "p1", m.matchId);
    expect(end.state!.status).toBe("finished");
    const st = end.state as { result: { turns: number; outcome: string } };
    expect(st.result.turns).toBe(24);
    expect(end.settlement!.trial!.decidedBy).toBe("hp");
    expect(end.settlement!.outcome).not.toBe("draw");
  }, 120_000);

  it("a forfeit is a loss: the streak breaks and nothing consoles it", () => {
    const s = setup();
    player(s.accounts, "p1");
    s.store.entries.set("p1", { name: "p1", points: 60, wins: 2, losses: 0, matches: 2, streak: 2, bestStreak: 2, day: Math.floor(NOW / DAY), rewardedToday: 2, winsVs: {}, scoredAt: NOW });
    const m = s.svc.challengeAgent("p1", "champion").match!;
    const v = s.svc.forfeit(m.matchId, "p1");
    expect(v.settlement!.outcome).toBe("lose");
    expect(v.settlement!.trial).toMatchObject({ outcome: "lose", points: 0, streak: 0, decidedBy: "forfeit" });
  });

  it("pairs two players in the event's queue, and never with the ranked queue", () => {
    const s = setup();
    player(s.accounts, "p1");
    player(s.accounts, "p2");
    const p3 = player(s.accounts, "p3");
    p3.activeTeam = [];
    expect(s.svc.joinTrialQueue("p1").status).toBe("queued");
    const m = s.svc.joinTrialQueue("p2").match!;
    expect(m.kind).toBe("trial");
    expect(m.trial!.mode).toBe("pvp");
    expect(m.trial!.difficulty).toBeNull();
  });

  it("never pairs two linked accounts; after the wait the Agent takes each", () => {
    const s = setup({ linked: () => true });
    player(s.accounts, "p1");
    player(s.accounts, "p2");
    s.svc.joinTrialQueue("p1");
    expect(s.svc.joinTrialQueue("p2").status).toBe("queued");
    // Both keep polling, as a waiting client does.
    for (let t = 0; t < config.trial.queueAgentAfterMs; t += 5_000) {
      s.clock.add(5_000);
      s.svc.poll("p2");
      if (t + 5_000 < config.trial.queueAgentAfterMs) expect(s.svc.poll("p1").status).toBe("queued");
    }
    const m = s.svc.poll("p1").match!;
    expect(m.trial).toMatchObject({ mode: "agent", difficulty: config.trial.queueAgentDifficulty });
    expect(s.svc.poll("p2").match!.trial!.mode).toBe("agent");
  });

  it("cannot start while the event is off, over, or for an excluded account", () => {
    const s = setup();
    player(s.accounts, "p1");
    s.trial.adminSetOn(false);
    expect(code(() => s.svc.challengeAgent("p1", "apprentice"))).toBe("TRIAL_NOT_RUNNING");
    s.trial.adminSetOn(true);
    s.trial.adminExclude("p1", true, "test", "admin");
    expect(code(() => s.svc.joinTrialQueue("p1"))).toBe("TRIAL_EXCLUDED");
    s.trial.adminExclude("p1", false, "", "admin");
    s.clock.add(config.trial.durationDays * DAY);
    expect(code(() => s.svc.challengeAgent("p1", "apprentice"))).toBe("TRIAL_NOT_RUNNING");
  });

  it("drops a queued player when the operator switches the event off", () => {
    const s = setup();
    player(s.accounts, "p1");
    s.svc.joinTrialQueue("p1");
    s.trial.adminSetOn(false);
    s.clock.add(1_000);
    expect(s.svc.poll("p1").status).toBe("idle");
  });
});

describe("the event's ladder", () => {
  const result = (over: Partial<TrialMatchResult> = {}): TrialMatchResult => {
    const r = { matchId: `m-${Math.random()}`, mode: "pvp" as const, a: "p1", b: "p2", winner: "p1", turns: 40, fightMs: 120_000, decidedBy: "battle" as const, startedAt: NOW, ...over };
    // Both players moved in a fought match, whoever they are.
    return { ...r, ownTurns: over.ownTurns ?? { [r.a]: 20, [r.b]: 20 } };
  };
  const base = config.trial.points;

  it("pays a win, more for each win of a streak up to its cap, and consoles a fought loss", () => {
    const s = setup();
    player(s.accounts, "p1");
    for (let i = 0; i < 7; i++) player(s.accounts, `o${i}`);
    const got = [0, 1, 2, 3, 4, 5, 6].map((i) => s.trial.settle(result({ b: `o${i}` }))["p1"]!.points);
    expect(got).toEqual([0, 1, 2, 3, 4, 5, 6].map((n) => base.pvpWin + Math.min(base.streakMax, base.streakStep * n)));
    const loss = s.trial.settle(result({ b: "o0", winner: "o0" }))["p1"]!;
    expect(loss).toMatchObject({ outcome: "lose", points: base.loss, streak: 0 });
  });

  it("pays the Agent's own points by its level, and the Agent gets no row", () => {
    const s = setup();
    player(s.accounts, "p1");
    const r = s.trial.settle(result({ mode: "agent", b: "agent:champion:p1", agent: { id: "agent:champion:p1", difficulty: "champion" } }));
    expect(r["p1"]!.points).toBe(base.agentWin.champion);
    expect(r["agent:champion:p1"]).toBeUndefined();
    expect(s.trial.ladder().map((x) => x.accountId)).toEqual(["p1"]);
  });

  it("pays nothing between linked accounts", () => {
    const s = setup({ linked: () => true });
    player(s.accounts, "p1");
    player(s.accounts, "p2");
    const r = s.trial.settle(result());
    expect(r["p1"]).toMatchObject({ points: 0, unrewarded: "linked-accounts" });
    expect(r["p2"]).toMatchObject({ points: 0, unrewarded: "linked-accounts" });
  });

  it("pays nothing past the day's limit, and the limit is a new one the next server day", () => {
    const s = setup();
    player(s.accounts, "p1");
    for (let i = 0; i < config.trial.dailyRewardedMatches; i++) {
      player(s.accounts, `o${i}`);
      expect(s.trial.settle(result({ b: `o${i}` }))["p1"]!.unrewarded).toBeUndefined();
    }
    expect(s.trial.settle(result({ b: "o0" }))["p1"]).toMatchObject({ points: 0, unrewarded: "daily-limit" });
    s.clock.add(DAY);
    expect(s.trial.settle(result({ b: "o1" }))["p1"]!.points).toBeGreaterThan(0);
  });

  it("pays no win that was not fought, and no win over the same player past the cap", () => {
    const s = setup();
    player(s.accounts, "p1");
    player(s.accounts, "p2");
    expect(s.trial.settle(result({ turns: config.trial.minTurnsForReward - 1 }))["p1"]).toMatchObject({ points: 0, unrewarded: "short-match" });
    for (let i = 0; i < config.trial.maxRewardedWinsVsOpponentPerDay; i++) expect(s.trial.settle(result())["p1"]!.points).toBeGreaterThan(0);
    expect(s.trial.settle(result())["p1"]).toMatchObject({ points: 0, unrewarded: "opponent-cap" });
  });


  // five forfeits at once against the Agent
  // counted as five matches played - the participation gold - and gave a
  // ladder rank with 0 points.
  it("a forfeit at once is not a match played: no participation, no place on the ladder", () => {
    const s = setup();
    player(s.accounts, "p1");
    const agent = { id: "agent:apprentice:p1", difficulty: "apprentice" as const };
    for (let i = 0; i < config.trial.participation.minMatches + 1; i++) {
      s.trial.settle(result({ mode: "agent", b: agent.id, agent, winner: agent.id, turns: 0, fightMs: 0, decidedBy: "forfeit", ownTurns: {} }));
    }
    expect(s.store.entries.get("p1")!.matches).toBe(0);
    expect(s.trial.ladder()).toEqual([]);
    expect(s.trial.view("p1").me.rank).toBeNull();
    const gold0 = s.accounts.get("p1")!.gold;
    s.clock.add(config.trial.durationDays * DAY);
    s.trial.finalizeIfDue();
    expect(s.accounts.get("p1")!.gold, "no participation gold").toBe(gold0);
  });

  it("a match counts as played once it was fought: its turns AND ranked's minFightMs of fight", () => {
    const s = setup();
    player(s.accounts, "p1");
    player(s.accounts, "p2");
    const live = config.pvp.live;
    s.trial.settle(result({ fightMs: live.minFightMs - 1 }));
    expect(s.store.entries.get("p1")!.matches, "too short").toBe(0);
    s.trial.settle(result({ fightMs: live.minFightMs }));
    expect(s.store.entries.get("p1")!.matches).toBe(1);
    expect(s.store.entries.get("p2")!.matches, "the loser played it too").toBe(1);
  });

  it("an opponent who leaves a running fight does not take the win's points with them", () => {
    const s = setup();
    player(s.accounts, "p1");
    player(s.accounts, "p2");
    // p2 went quiet: few unit-turns, none of his own, but the fight ran a minute and p1 moved.
    const r = s.trial.settle(result({ turns: 5, fightMs: 60_000, decidedBy: "forfeit", ownTurns: { p1: 2, p2: 0 } }));
    expect(r["p1"]!.points).toBe(base.pvpWin);
    expect(r["p1"]!.unrewarded).toBeUndefined();
    // ...but a forfeit inside the first seconds is no fight.
    const quick = s.trial.settle(result({ b: "p3", turns: 1, fightMs: 3_000, decidedBy: "forfeit", ownTurns: { p1: 1, p3: 0 } }));
    expect(quick["p1"]).toMatchObject({ points: 0, unrewarded: "short-match" });
  });

  it("pays the final ladder once when the event is over: Gold, scrolls and a title by rank, a little for those who played enough", () => {
    const s = setup();
    for (const id of ["p1", "p2", "p3"]) player(s.accounts, id);
    s.trial.settle(result({ a: "p1", b: "p2", winner: "p1" }));
    s.trial.settle(result({ a: "p2", b: "p3", winner: "p2", turns: 1 })); // p2 wins nothing, p3 loses unfought
    const gold0 = s.accounts.get("p1")!.gold;
    s.clock.add(config.trial.durationDays * DAY);
    s.trial.view("p1"); // the first request after the end pays
    const p1 = s.accounts.get("p1")!;
    const top = config.trial.prizes[0]!;
    expect(p1.gold - gold0).toBe(top.gold);
    expect(p1.eventTitles?.[0]).toMatchObject({ title: top.title, rank: 1 });
    expect(s.notify.list("p1").some((n) => n.text.includes("#1"))).toBe(true);
    // Once: a second request after the end pays nothing more.
    s.trial.view("p2");
    expect(s.accounts.get("p1")!.gold - gold0).toBe(top.gold);
    expect(s.trial.view("p1").me.final).toMatchObject({ rank: 1, gold: top.gold });
  });

  it("leaves an excluded account off the ladder and out of the prizes", () => {
    const s = setup();
    player(s.accounts, "p1");
    player(s.accounts, "p2");
    s.trial.settle(result());
    s.trial.adminExclude("p1", true, "farming", "admin");
    expect(s.trial.ladder().map((r) => r.accountId)).toEqual(["p2"]);
    const gold0 = s.accounts.get("p1")!.gold;
    s.clock.add(config.trial.durationDays * DAY);
    s.trial.finalizeIfDue();
    expect(s.accounts.get("p1")!.gold).toBe(gold0);
  });

  it("opens from the env once, at the date it names", () => {
    const s = setup();
    const at = "2026-12-01T12:00:00Z";
    expect(s.trial.openFromEnv({ TRIAL_STARTS_AT: at })).toContain("opened");
    expect(s.trial.openFromEnv({ TRIAL_STARTS_AT: at })).toContain("already exists");
    expect(s.trial.phase()).toBe("upcoming");
    expect(s.store.event!.endsAt - Date.parse(at)).toBe(config.trial.durationDays * DAY);
  });

  it("keeps everything across a snapshot", () => {
    const s = setup();
    player(s.accounts, "p1");
    player(s.accounts, "p2");
    s.trial.settle(result());
    s.trial.adminExclude("p2", true, "x", "admin");
    const copy = new TrialStore();
    copy.hydrate(JSON.parse(JSON.stringify(s.store.serialize())));
    expect(copy.serialize()).toEqual(s.store.serialize());
  });
});
