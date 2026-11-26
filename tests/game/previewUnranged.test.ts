/**
 * Every damaging cast in PvP has a damage range now (2026-10-18): the per-spell
 * reactions that scaled slots 2 and 3 after the decision are gone, so nothing
 * the engine cannot predict touches a cast's damage any more - only the
 * Arena's blessings, which the range counts (src/engine/blessings.ts). The
 * modes pass no `unranged`: every skill of the pending turn that deals damage
 * has its `damagePreview` entry, `unrangedSkills` is empty, and the cast lands
 * inside its range - with a blessing in force too.
 *
 * Until then (2026-10-16) a skill-checked cast had no range at all, and the
 * client drew no number and no shadow for it.
 */
import { describe, it, expect } from "vitest";
import { resolveArena, resolveManual, type ManualAwaiting } from "../../src/engine/manual";
import { CasualPvpService, type CasualSettlement } from "../../src/game/pvp-casual";
import { LivePvpService } from "../../src/game/pvp-live";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { DEFAULT_CONFIG, createAccount } from "../../src/game/config";
import type { Action, BattleInput } from "../../src/types/io";
import type { BattleEvent } from "../../src/types/events";

const NOW = 1_000_000;
const NO_PICK = { ...DEFAULT_CONFIG, pvp: { ...DEFAULT_CONFIG.pvp, live: { ...DEFAULT_CONFIG.pvp.live, pickMs: 0 } } };

function seed(accounts: InMemoryAccountRepository, id: string) {
  // dagerna: damaging spells in slots 2 and 3, the slots the reactions used to scale
  const a = createAccount(id, NOW, DEFAULT_CONFIG, [{ instanceId: `${id}-h1`, heroId: "dagerna", level: 10, xp: 0, unlockedSpells: 3 }], id);
  a.activeTeam = [`${id}-h1`];
  a.energy = 100;
  a.tutorialDone = true;
  accounts.save(a);
}

const damaging = (s: ManualAwaiting) => s.availableSkills.filter((k) => (k.damageMultiplier ?? 0) > 0);

/** The damage one cast laid on `target`: the hits of the cast that follows the decision. */
function castOn(log: readonly BattleEvent[], from: number, actorId: string, target: string): number {
  const cast = log.slice(from);
  const used = cast.findIndex((e) => e.type === "skill-used" && e.sourceId === actorId);
  const end = cast.findIndex((e, i) => i > used && (e.type === "skill-used" || e.type === "turn-start"));
  return cast.slice(used, end < 0 ? undefined : end)
    .filter((e) => e.type === "damage" && e.targetId === target)
    .reduce((t, e) => t + (e as { amount: number }).amount, 0);
}

describe("the PvP modes hand out a range for every damaging cast", () => {
  it("casual: slots 2 and 3 have their range, nothing is unranged, and the cast lands in it", () => {
    const accounts = new InMemoryAccountRepository();
    seed(accounts, "p1");
    const svc = new CasualPvpService({ minigameReview: () => {}, arenaScenes: null, accounts, idempotency: new InMemoryIdempotencyStore<CasualSettlement>(), clock: { now: () => NOW }, config: DEFAULT_CONFIG });
    const view = svc.start("p1", "easy");
    if (view.state.status !== "awaiting") throw new Error("not awaiting");
    const s = view.state;
    const all = damaging(s);
    expect(all.length).toBeGreaterThanOrEqual(3);
    for (const k of all) expect(s.damagePreview[k.id], `a range for ${k.id}`).toBeDefined();
    expect(s.unrangedSkills).toEqual([]);
    // the strongest - the slot a reaction used to scale - lands inside its range
    const top = all[all.length - 1]!;
    const target = s.enemies.find((u) => u.alive)!;
    const est = s.damagePreview[top.id]![target.id]![target.id]!;
    const after = svc.act(view.matchId, "p1", { skillId: top.id, targetId: target.id });
    const log = after.state.status === "finished" ? after.state.result.log : after.state.log;
    const sum = castOn(log, s.log.length, s.actorId, target.id);
    expect([est.min, est.max]).toContain(sum);
  });

  it("ranked (live): the same for the side whose turn it is", () => {
    const accounts = new InMemoryAccountRepository();
    seed(accounts, "p1");
    seed(accounts, "p2");
    const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock: { now: () => NOW }, config: NO_PICK });
    svc.joinQueue("p1");
    svc.joinQueue("p2");
    const first = svc.poll("p1").match!;
    const actor = first.yourTurn ? "p1" : "p2";
    const s = svc.poll(actor).match!.state!;
    if (s.status !== "awaiting") throw new Error("not awaiting");
    const all = damaging(s);
    expect(all.length).toBeGreaterThanOrEqual(3);
    for (const k of all) expect(s.damagePreview[k.id]).toBeDefined();
    expect(s.unrangedSkills).toEqual([]);
  });
});

describe("the range counts the blessings in force", () => {
  it("with fury on the caster's side and bulwark on the target's, every slot's range holds the cast", () => {
    const accounts = new InMemoryAccountRepository();
    seed(accounts, "p1");
    seed(accounts, "p2");
    // HP enough for one hero a side to live through the blessings' 16 unit-turns
    const config = { ...NO_PICK, pvp: { ...NO_PICK.pvp, pace: { hpScale: 3, defScale: 1 } } };
    const svc = new LivePvpService({ linked: () => false, queueBot: null, minigameReview: () => {}, arenaScenes: null, accounts, clock: { now: () => NOW }, config });
    svc.joinQueue("p1");
    svc.joinQueue("p2");
    // the match's own battle, replayed with both blessings from minigame 1 on
    const input = (svc as unknown as { matches: Map<string, { input: BattleInput }> }).matches.values().next().value!.input;
    // (the later minigames played with nothing won, so the replay does not stop for them while the blessings hold)
    const minigames = [{ n: 1, grants: [{ side: "ally" as const, id: "fury" as const }, { side: "enemy" as const, id: "bulwark" as const }] }, ...[2, 3, 4, 5, 6, 7, 8].map((n) => ({ n, grants: [] }))];
    const opts = { controlled: ["ally", "enemy"] as ("ally" | "enemy")[], minigames };
    let actions: Action[] = [];
    let out = resolveArena(input, actions, opts);
    let checked = 0;
    for (let i = 0; i < 200 && out.status === "awaiting"; i++) {
      const s = out;
      const foes = s.actorSide === "ally" ? s.enemies : s.allies;
      const target = foes.find((u) => u.alive)!;
      // the strongest skill off cooldown: slot 3 or 2 whenever it is up
      const skill = [...damaging(s)].reverse()[0] ?? s.availableSkills[0]!;
      const est = s.damagePreview[skill.id]?.[target.id]?.[target.id];
      actions = [...actions, { skillId: skill.id, targetId: target.id }];
      out = resolveArena(input, actions, opts);
      if (!est || s.blessings.length === 0 || s.actorSide !== "ally") continue;
      const log = out.status === "finished" ? out.result.log : out.log;
      expect([est.min, est.max]).toContain(castOn(log, s.log.length, s.actorId, target.id));
      // and without the blessings the same cast's range is another one
      const plain = resolveManual(input, actions.slice(0, -1), { controlled: ["ally", "enemy"] });
      if (plain.status === "awaiting") expect(plain.damagePreview[skill.id]?.[target.id]?.[target.id]?.min).not.toBe(est.min);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(2);
  });
});
