/**
 * The fighters' voices in battle (audio/voiceCues.ts, 2026-10-06): a hit
 * fighter grunts beside the blow's own sound, once per fighter per beat; a
 * blow that kills plays its own sound and the death cry instead of the grunt;
 * a DoT that kills cries out too; a voice is never sped up.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { BattleState } from "./api";

const plays: { cue: string; opts: { speed?: number; fixedPitch?: boolean } }[] = [];
// every sound "lasts" a long time, so each is still sounding when the next turn starts
const faded: string[] = [];
vi.mock("./audio", async (orig) => ({
  ...(await orig<typeof import("./audio")>()),
  play: (cue: string, opts = {}) => {
    plays.push({ cue, opts });
    return { duration: 30, stop: () => { faded.push(`${cue} stopped`); }, fadeOut: () => { faded.push(cue); } };
  },
}));
const { default: Battle } = await import("./Battle.svelte");

const unit = (id: string, name: string, side: "ally" | "enemy", hp = 100) =>
  ({ id, name, side, hp, maxHp: 100, atb: 0, alive: hp > 0, effects: [], element: null });
const start = (units: { id: string; name: string }[]) => ({ type: "battle-start", units });
const state = (allies: object[], enemies: object[], log: object[]) =>
  ({ status: "awaiting", turn: 1, actorId: "ally-0", availableSkills: [], allies, enemies, wave: 1, lastWave: true, log }) as unknown as BattleState;
const settled = (c: HTMLElement) => waitFor(() => expect(c.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
const cues = () => plays.map((p) => p.cue);
const voices = () => cues().filter((c) => c.startsWith("voice."));

/** Render a fight, let its opening settle, then play `more` and return what sounded. */
async function play(allies: ReturnType<typeof unit>[], enemies: ReturnType<typeof unit>[], after: { allies: object[]; enemies: object[] }, more: object[], speed = 1) {
  const opening = [start([...allies, ...enemies].map(({ id, name }) => ({ id, name }))), { type: "turn-start", unitId: "ally-0" }];
  const { container, rerender } = render(Battle, { props: { battle: state(allies, enemies, opening), speed, onSubmit: () => {}, onExit: () => {} } });
  await settled(container);
  plays.length = 0;
  await rerender({ battle: state(after.allies, after.enemies, [...opening, ...more, { type: "turn-start", unitId: "ally-0" }]) });
  await settled(container);
  return container;
}

beforeEach(() => { plays.length = 0; faded.length = 0; });

describe("voices in battle", () => {
  it("a two-hit crit on a skeleton: the axe on each hit, and ONE grunt, beside the first", async () => {
    await play([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Skeleton", "enemy")],
      { allies: [unit("ally-0", "Mesna", "ally")], enemies: [unit("enemy-0", "Skeleton", "enemy", 40)] }, [
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "mesna.axe-swing" },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: true, remainingHp: 70 },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 1, amount: 30, crit: true, remainingHp: 40 },
      ]);
    expect(cues().filter((c) => c === "spell.axe.hit")).toHaveLength(2);
    expect(voices()).toEqual(["voice.skeleton.hit.a"]);
    // with the blow, not before it
    expect(cues().indexOf("voice.skeleton.hit.a")).toBeGreaterThan(cues().indexOf("spell.axe.hit"));
  }, 40000);

  // At most two grunts at once (the developer, 2026-10-06): four were a crowd.
  it("an AoE on four: two grunts, never more - and all four numbers", async () => {
    const team = ["Mesna", "Lena", "Flena", "Ryass"].map((n, i) => unit(`ally-${i}`, n, "ally"));
    const born: string[] = [];
    const seen = new WeakSet<Element>();
    const mo = new MutationObserver(() => {
      for (const f of document.querySelectorAll(".floater")) if (!seen.has(f)) { seen.add(f); born.push(f.textContent ?? ""); }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    await play(team, [unit("enemy-0", "Witch", "enemy")], { allies: team.map((a) => ({ ...a, hp: 80 })), enemies: [unit("enemy-0", "Witch", "enemy")] }, [
      { type: "turn-start", unitId: "enemy-0" },
      { type: "skill-used", sourceId: "enemy-0", targetIds: team.map((a) => a.id), skillId: "witch.hex-bolt" },
      ...team.map((a) => ({ type: "damage", sourceId: "enemy-0", targetId: a.id, hitIndex: 0, amount: 20, crit: false, remainingHp: 80 })),
    ]);
    expect(voices().filter((v) => v.includes(".hit."))).toHaveLength(2);
    expect(cues()).toContain("spell.hex.hit");
    mo.disconnect();
    expect(born, "every fighter's number").toEqual(["-20", "-20", "-20", "-20"]);
  }, 40000);

  it("an AoE that kills three kinds: three death cries - cries are not capped", async () => {
    const foes = [unit("enemy-0", "Zombie", "enemy"), unit("enemy-1", "Gargoyle", "enemy"), unit("enemy-2", "Witch", "enemy")];
    await play([unit("ally-0", "Memfis", "ally")], foes,
      { allies: [unit("ally-0", "Memfis", "ally")], enemies: foes.map((f) => ({ ...f, hp: 0, alive: false })) }, [
        { type: "skill-used", sourceId: "ally-0", targetIds: foes.map((f) => f.id), skillId: "memfis.air-slash" },
        ...foes.flatMap((f) => [
          { type: "damage", sourceId: "ally-0", targetId: f.id, hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
          { type: "unit-defeated", unitId: f.id },
        ]),
      ]);
    expect(voices().sort()).toEqual(["voice.gargoyle.death", "voice.witch.death", "voice.zombie.death"]);
  }, 40000);

  it("a blow that kills: its own sound still plays, and the death cry instead of the grunt", async () => {
    await play([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Gargoyle", "enemy")],
      { allies: [unit("ally-0", "Mesna", "ally")], enemies: [unit("enemy-0", "Gargoyle", "enemy", 0)] }, [
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "mesna.rending-cleave" },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
        { type: "unit-defeated", unitId: "enemy-0" },
      ]);
    expect(cues(), "the weapon is heard on the killing blow").toContain("spell.axe.hitHeavy");
    expect(voices()).toEqual(["voice.gargoyle.death"]);
    expect(cues().indexOf("voice.gargoyle.death")).toBeGreaterThan(cues().indexOf("spell.axe.hitHeavy"));
  }, 40000);

  it("a DoT that kills: the tick's sound and the death cry", async () => {
    await play([unit("ally-0", "Hanca", "ally")], [unit("enemy-0", "Zombie", "enemy", 5)],
      { allies: [unit("ally-0", "Hanca", "ally")], enemies: [unit("enemy-0", "Zombie", "enemy", 0)] }, [
        { type: "turn-start", unitId: "enemy-0" },
        { type: "effect-tick", targetId: "enemy-0", effect: "dot-burn", amount: 5, remainingHp: 0 },
        { type: "unit-defeated", unitId: "enemy-0" },
      ]);
    expect(cues()).toContain("spell.tick.burn");
    expect(voices()).toEqual(["voice.zombie.death"]);
  }, 40000);

  it("an elemental variant sounds like its base: Dohan is Mohan's own voice", async () => {
    await play([unit("ally-0", "Dohan", "ally")], [unit("enemy-0", "Deathknight", "enemy")],
      { allies: [unit("ally-0", "Dohan", "ally", 70)], enemies: [unit("enemy-0", "Deathknight", "enemy")] }, [
        { type: "turn-start", unitId: "enemy-0" },
        { type: "skill-used", sourceId: "enemy-0", targetIds: ["ally-0"], skillId: "deathknight.death-strike" },
        { type: "damage", sourceId: "enemy-0", targetId: "ally-0", hitIndex: 0, amount: 30, crit: false, remainingHp: 70 },
      ]);
    expect(voices()).toEqual(["voice.mohan.hit.b"]); // his first since hit a was struck out (2026-10-08)
  }, 40000);

  it("at 3x a voice is never sped up", async () => {
    await play([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Witch", "enemy")],
      { allies: [unit("ally-0", "Mesna", "ally")], enemies: [unit("enemy-0", "Witch", "enemy", 70)] }, [
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "mesna.axe-swing" },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: false, remainingHp: 70 },
      ], 3);
    const v = plays.find((p) => p.cue === "voice.witch.hit.a")!;
    expect(v.opts.speed).toBe(3);
    expect(v.opts.fixedPitch).toBe(true);
  }, 40000);

  // Found by the recorder (2026-10-06): at 3x an ally's death is followed by
  // the next turn 30 ms later, and the turn's fade took the cry 33 ms in.
  it("at 3x a death cry plays out across the next turn; the blow's sound is faded there as before", async () => {
    await play([unit("ally-0", "Mesna", "ally"), unit("ally-1", "Lena", "ally")], [unit("enemy-0", "Zombie", "enemy")],
      { allies: [unit("ally-0", "Mesna", "ally"), unit("ally-1", "Lena", "ally", 0)], enemies: [unit("enemy-0", "Zombie", "enemy")] }, [
        { type: "turn-start", unitId: "enemy-0" },
        { type: "skill-used", sourceId: "enemy-0", targetIds: ["ally-1"], skillId: "zombie.rotten-claw" },
        { type: "damage", sourceId: "enemy-0", targetId: "ally-1", hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
        { type: "unit-defeated", unitId: "ally-1" },
      ], 3);
    expect(voices()).toEqual(["voice.lena.death"]);
    expect(faded, "the claw is faded at the next turn").toContain("spell.claw");
    expect(faded, "the cry is not").not.toContain("voice.female.death");
  }, 40000);

  it("two witches dying to one blow cry once - the same file twice is only louder", async () => {
    const witches = [unit("enemy-0", "Witch", "enemy"), unit("enemy-1", "Witch", "enemy")];
    await play([unit("ally-0", "Memfis", "ally")], witches,
      { allies: [unit("ally-0", "Memfis", "ally")], enemies: witches.map((w) => ({ ...w, hp: 0, alive: false })) }, [
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0", "enemy-1"], skillId: "memfis.air-slash" },
        ...witches.flatMap((w) => [
          { type: "damage", sourceId: "ally-0", targetId: w.id, hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
          { type: "unit-defeated", unitId: w.id },
        ]),
      ]);
    expect(voices()).toEqual(["voice.witch.death"]);
  }, 40000);
});
