/**
 * The battle plays each spell's own sounds (audio/spellCues.ts, 2026-10-05):
 * the cast as the take starts, the impact with each hit's number - once per
 * hit of a multi-hit cast, once for a whole AoE - a DoT tick's sound with the
 * tick, and a debuff landing on four targets as one sound, not four.
 *
 * ON FAKE CLOCKS, the whole file (2026-10-17; Feekin's part since 2026-10-12): the arrow rain's hit and shower
 * after the shot, Flena's draw after the click and the fades between beats were held against the real clock,
 * the machine's load in them. Every clock the battle reads is the fake one (test/fakeClock.ts) and only the
 * test moves it, so what is measured is the beat's timing, not the machine's.
 */
import { render } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { BattleState } from "./api";
import { useFakeClocks, advanceUntil } from "./test/fakeClock";
import { CUT_FADE_S } from "./audio/engine";
import { RAIN_TOTAL_MS, RAIN_UP_FRAC } from "./combat/spellLooks";
import { swingDurationMs } from "./combat/swingClip";

const played: string[] = [];
const plays: { cue: string; opts: { speed?: number; windowMs?: number; fixedPitch?: boolean }; t: number; task: number }[] = [];
/** Which macrotask we are in: bumped by a setTimeout(0) loop while a test runs
 *  one (taskClock below). Two things with the same number happened in the same
 *  task - with nothing on screen in between - however loaded the machine is.
 *  On the fake clock a task is one of its timers: the loop's own runs every
 *  fake millisecond, and the observers' microtasks run after each timer. */
let task = 0;
// every sound "lasts" a long time, so each is still sounding when the next beat starts
const ends: { cue: string; how: "stop" | "fade"; seconds?: number; t: number }[] = [];
vi.mock("./audio", async (orig) => ({
  ...(await orig<typeof import("./audio")>()),
  play: (cue: string, opts = {}) => {
    played.push(cue);
    plays.push({ cue, opts, t: performance.now(), task });
    return {
      duration: 30,
      stop: () => { ends.push({ cue, how: "stop", t: performance.now() }); },
      fadeOut: (seconds: number) => { ends.push({ cue, how: "fade", seconds, t: performance.now() }); },
    };
  },
}));
const { default: Battle } = await import("./Battle.svelte");

const unit = (id: string, name: string, side: "ally" | "enemy", hp = 100) =>
  ({ id, name, side, hp, maxHp: 100, atb: 0, alive: true, effects: [], element: null });
const start = (units: { id: string; name: string }[]) => ({ type: "battle-start", units });
const state = (allies: object[], enemies: object[], log: object[], actorId = "ally-0") =>
  ({ status: "awaiting", turn: 1, actorId, availableSkills: [], allies, enemies, wave: 1, lastWave: true, log }) as unknown as BattleState;
const settled = (c: HTMLElement) => advanceUntil(() => c.querySelector(".battle.seqlock") === null, 20000, "the battle's sequence");

beforeEach(() => { played.length = 0; plays.length = 0; ends.length = 0; useFakeClocks(); });
afterEach(() => { vi.useRealTimers(); });

/** Starts the task counter; the returned function stops it. */
function taskClock(): () => void {
  let id: ReturnType<typeof setTimeout>;
  const tick = () => { task++; id = setTimeout(tick, 0); };
  id = setTimeout(tick, 0);
  return () => clearTimeout(id);
}

// round 4: an arrow rain's hit comes when the rain lands, RAIN_TOTAL_MS after the shot
describe("Longbo's arrow rain", () => {
  it("the shot's sound as it leaves the bow, the hit's when the rain lands, RAIN_TOTAL_MS later", async () => {
    const opening = [start([{ id: "ally-0", name: "Longbo" }, { id: "enemy-0", name: "Goblin" }]), { type: "turn-start", unitId: "ally-0" }];
    const { container, rerender } = render(Battle, {
      props: { battle: state([unit("ally-0", "Longbo", "ally")], [unit("enemy-0", "Goblin", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await settled(container);
    plays.length = 0;
    await rerender({
      battle: state([unit("ally-0", "Longbo", "ally")], [unit("enemy-0", "Goblin", "enemy", 70)], [
        ...opening,
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "longbo.arrow-rain" },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: false, remainingHp: 70 },
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    await settled(container);
    const shot = plays.find((p) => p.cue === "battle.projectile");
    // the spell's own impact sound (Arrow Rain's is spell.arrow.rain)
    const hit = plays.find((p) => shot && p.t > shot.t && p.cue === "spell.arrow.rain");
    expect(shot, "the shot").toBeDefined();
    expect(hit, "the hit").toBeDefined();
    expect(hit!.t - shot!.t, "the hit when the rain lands").toBeGreaterThan(RAIN_TOTAL_MS * 0.8);
    // 2026-10-11, the developer: "the sound of arrows raining down, not only the impact" - as the shower starts falling
    const fall = plays.find((p) => shot && p.t > shot.t && p.cue === "spell.arrow.rainFall");
    expect(fall, "the shower's sound").toBeDefined();
    expect(fall!.t - shot!.t, "as the shower starts to fall").toBeGreaterThan(RAIN_TOTAL_MS * RAIN_UP_FRAC * 0.8);
    expect(fall!.t, "before the hit").toBeLessThan(hit!.t);
  }, 40000);
});

describe("spell sounds in battle", () => {
  it("Mesna's crit swing: the cast once, then the axe on each of its two hits", async () => {
    const opening = [start([{ id: "ally-0", name: "Mesna" }, { id: "enemy-0", name: "Goblin" }]), { type: "turn-start", unitId: "ally-0" }];
    const { container, rerender } = render(Battle, {
      props: { battle: state([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Goblin", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await settled(container);
    played.length = 0;
    await rerender({
      battle: state([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Goblin", "enemy", 40)], [
        ...opening,
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "mesna.axe-swing" },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: true, remainingHp: 70 },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 1, amount: 30, crit: true, remainingHp: 40 },
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    await settled(container);
    const spell = played.filter((c) => c.startsWith("spell."));
    expect(spell).toEqual(["spell.axe.swing", "spell.axe.hit", "spell.axe.hit"]);
  }, 40000);

  it("the witch's AoE: one impact and one debuff for the whole team", async () => {
    const allies = ["ally-0", "ally-1", "ally-2", "ally-3"].map((id, i) => unit(id, ["Mesna", "Lena", "Flena", "Ryass"][i]!, "ally"));
    const opening = [start([...allies, unit("enemy-0", "Witch", "enemy")].map(({ id, name }) => ({ id, name }))), { type: "turn-start", unitId: "ally-0" }];
    const { container, rerender } = render(Battle, {
      props: { battle: state(allies, [unit("enemy-0", "Witch", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await settled(container);
    played.length = 0;
    await rerender({
      battle: state(allies.map((a) => ({ ...a, hp: 80 })), [unit("enemy-0", "Witch", "enemy")], [
        ...opening,
        { type: "turn-start", unitId: "enemy-0" },
        { type: "skill-used", sourceId: "enemy-0", targetIds: allies.map((a) => a.id), skillId: "witch.hex-bolt" },
        ...allies.flatMap((a) => [
          { type: "damage", sourceId: "enemy-0", targetId: a.id, hitIndex: 0, amount: 20, crit: false, remainingHp: 80 },
          { type: "effect-applied", sourceId: "enemy-0", targetId: a.id, effect: "dot-poison", duration: 3, value: 7.5 },
        ]),
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    await settled(container);
    const spell = played.filter((c) => c.startsWith("spell."));
    expect(spell).toEqual(["spell.hex.cast", "spell.hex.hit", "spell.debuff"]);
  }, 40000);

  // A shot flies once (2026-10-06): fireAll() at the walk back went through
  // the first hit again and fired its projectile - and its sound - a second
  // time, as the next turn began. The sound rides the same branch as the shot.
  // 2026-10-08, round 5, the developer: "the bow's draw is still too early - not straight after the click on
  // the attack": Flena 1's draw is heard as she draws her string, f28 of her take, not as the take starts
  it("Flena's attack: the draw is heard as she draws the string, not with the click", async () => {
    const opening = [start([{ id: "ally-0", name: "Flena" }, { id: "enemy-0", name: "Goblin" }]), { type: "turn-start", unitId: "ally-0" }];
    const { container, rerender } = render(Battle, {
      props: { battle: state([unit("ally-0", "Flena", "ally")], [unit("enemy-0", "Goblin", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await settled(container);
    plays.length = 0;
    const t0 = performance.now();
    await rerender({
      battle: state([unit("ally-0", "Flena", "ally")], [unit("enemy-0", "Goblin", "enemy", 70)], [
        ...opening,
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "flena.quick-shot" },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: false, remainingHp: 70 },
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    await settled(container);
    const take = swingDurationMs("flena", "ally", "flena.quick-shot", false)!;
    const draw = plays.find((p) => p.cue === "spell.bow.draw");
    const shot = plays.find((p) => p.cue === "battle.projectile");
    expect(draw, "the draw").toBeDefined();
    expect(draw!.t - t0, "not with the click: at f28 of her take").toBeGreaterThan(take * (28 / 60) * 0.9);
    expect(shot!.t, "and before the arrow leaves").toBeGreaterThan(draw!.t);
  }, 40000);

  it("a ranged attack fires its projectile once", async () => {
    const opening = [start([{ id: "ally-0", name: "Flena" }, { id: "enemy-0", name: "Goblin" }]), { type: "turn-start", unitId: "ally-0" }];
    const { container, rerender } = render(Battle, {
      props: { battle: state([unit("ally-0", "Flena", "ally")], [unit("enemy-0", "Goblin", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await settled(container);
    played.length = 0;
    await rerender({
      battle: state([unit("ally-0", "Flena", "ally")], [unit("enemy-0", "Goblin", "enemy", 70)], [
        ...opening,
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "flena.quick-shot" },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: false, remainingHp: 70 },
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    await settled(container);
    expect(played.filter((c) => c === "battle.projectile")).toEqual(["battle.projectile"]);
  }, 40000);

  it("a DoT tick plays its own sound with the tick", async () => {
    const opening = [start([{ id: "ally-0", name: "Mesna" }, { id: "enemy-0", name: "Goblin" }]), { type: "turn-start", unitId: "ally-0" }];
    const { container, rerender } = render(Battle, {
      props: { battle: state([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Goblin", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await settled(container);
    played.length = 0;
    await rerender({
      battle: state([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Goblin", "enemy", 93)], [
        ...opening,
        { type: "turn-start", unitId: "enemy-0" },
        { type: "effect-tick", targetId: "enemy-0", effect: "dot-burn", amount: 7, remainingHp: 93 },
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    await settled(container);
    expect(played.filter((c) => c.startsWith("spell."))).toEqual(["spell.tick.burn"]);
  }, 40000);

  // A faster battle (2026-10-05): the sound still starts with its event, and
  // the engine is told the speed and how long the event lasts at 1x, so it can
  // fit the sound to it (audio/engine.ts fitToSpeed).
  for (const speed of [1, 2, 3]) {
    it(`at ${speed}x each hit's sound starts with its number, and carries the speed and its window`, async () => {
      const opening = [start([{ id: "ally-0", name: "Mesna" }, { id: "enemy-0", name: "Goblin" }]), { type: "turn-start", unitId: "ally-0" }];
      const { container, rerender } = render(Battle, {
        props: { battle: state([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Goblin", "enemy")], opening), speed, onSubmit: () => {}, onExit: () => {} },
      });
      await settled(container);
      plays.length = 0;
      const born: { text: string; t: number; task: number }[] = [];
      const seen = new WeakSet<Element>();
      const mo = new MutationObserver(() => {
        for (const f of container.querySelectorAll(".floater")) if (!seen.has(f)) { seen.add(f); born.push({ text: f.textContent ?? "", t: performance.now(), task }); }
      });
      mo.observe(container, { childList: true, subtree: true });
      const stopClock = taskClock();
      await rerender({
        battle: state([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Goblin", "enemy", 40)], [
          ...opening,
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "mesna.axe-swing" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 25, crit: true, remainingHp: 75 },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 1, amount: 35, crit: true, remainingHp: 40 },
          { type: "turn-start", unitId: "ally-0" },
        ]),
      });
      await settled(container);
      mo.disconnect();
      stopClock();
      const hits = plays.filter((p) => p.cue === "spell.axe.hit");
      expect(hits).toHaveLength(2);
      const numbers = [born.find((b) => b.text === "-25")!, born.find((b) => b.text === "-35")!];
      hits.forEach((h, i) => {
        // The same task, not "within 20 ms": wall time between the two is the
        // machine's load as much as the battle's timing, and a loaded run
        // measured 59 and 181 ms for a sound and a number that landed together.
        expect(numbers[i]!.task, `hit ${i + 1} at ${speed}x: the number lands in the sound's own task`).toBe(h.task);
        expect(h.opts.speed).toBe(speed);
        expect(h.opts.windowMs, "a hit's window is the rest of the take and the walk back").toBeGreaterThan(0);
      });
      const cast = plays.find((p) => p.cue === "spell.axe.swing")!;
      expect(cast.opts.speed).toBe(speed);
      expect(cast.opts.windowMs, "a cast's window is its take").toBeGreaterThan(0);
      expect(cast.t).toBeLessThan(hits[0]!.t);
    }, 40000);

    it(`at ${speed}x a sound still sounding when the next beat starts is ${speed > 1 ? "faded then, never stopped flat" : "left to play out"}`, async () => {
      const opening = [start([{ id: "ally-0", name: "Mesna" }, { id: "enemy-0", name: "Goblin" }]), { type: "turn-start", unitId: "ally-0" }];
      const { container, rerender } = render(Battle, {
        props: { battle: state([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Goblin", "enemy")], opening), speed, onSubmit: () => {}, onExit: () => {} },
      });
      await settled(container);
      plays.length = 0;
      ends.length = 0;
      await rerender({
        battle: state([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", "Goblin", "enemy", 33)], [
          ...opening,
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "mesna.axe-swing" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 25, crit: true, remainingHp: 75 },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 1, amount: 35, crit: true, remainingHp: 40 },
          // the next turn: the goblin's burn ticks, then its poison - two beats of one turn
          { type: "turn-start", unitId: "enemy-0" },
          { type: "effect-tick", targetId: "enemy-0", effect: "dot-burn", amount: 7, remainingHp: 33 },
          { type: "effect-tick", targetId: "enemy-0", effect: "dot-poison", amount: 0, remainingHp: 33 },
          { type: "turn-start", unitId: "ally-0" },
        ]),
      });
      await settled(container);
      const swing = plays.filter((p) => p.cue === "spell.axe.swing" || p.cue === "spell.axe.hit");
      expect(swing).toHaveLength(3);
      const tick = plays.find((p) => p.cue === "spell.tick.burn")!;
      expect(tick).toBeDefined();
      expect(ends.filter((e) => e.how === "stop"), "never stopped flat").toEqual([]);
      const faded = ends.filter((e) => e.cue === "spell.axe.swing" || e.cue === "spell.axe.hit");
      if (speed === 1) {
        expect(ends, "at 1x every sound plays out").toEqual([]);
        return;
      }
      // all three of the swing's sounds, each with a short fade, once the swing is over and before the tick
      expect(faded.map((e) => e.cue).sort()).toEqual(["spell.axe.hit", "spell.axe.hit", "spell.axe.swing"]);
      for (const e of faded) {
        expect(e.seconds).toBe(CUT_FADE_S);
        expect(e.t, "not before the swing's last sound").toBeGreaterThanOrEqual(swing.at(-1)!.t);
        expect(e.t, "by the time the next beat sounds").toBeLessThanOrEqual(tick.t);
      }
      // the tick is faded in turn, by Mesna's next turn - after it sounded
      const tickEnd = ends.find((e) => e.cue === "spell.tick.burn");
      expect(tickEnd?.how).toBe("fade");
      expect(tickEnd!.t).toBeGreaterThanOrEqual(tick.t);
      // ...and not by the poison's tick, a beat of the same turn
      const poison = plays.find((p) => p.cue === "spell.tick.poison")!;
      expect(poison).toBeDefined();
      expect(tickEnd!.t, "a beat inside one turn fades nothing").toBeGreaterThan(poison.t);
    }, 40000);
  }
});

// 2026-10-11, the developer: "Feekin spell 3, normal and crit - the wind-up sound is missing"
describe("Feekin's wind-up", () => {
  // ON A FAKE CLOCK (the file's, above). The two sounds are ~108 ms
  // apart on the beat's own clock, which runs inside animation frames: on a
  // loaded machine (several suites at once) one real frame spanned
  // both moments, they played in the same frame and the wall clock between
  // them read ~1 ms (2026-10-12). A fake clock gives every frame 16 ms, so
  // what is measured is the beat's timing, not the machine's.

  async function flurry(crit: boolean) {
    const opening = [start([{ id: "ally-0", name: "Feekin" }, { id: "enemy-0", name: "Goblin" }]), { type: "turn-start", unitId: "ally-0" }];
    const { container, rerender } = render(Battle, {
      props: { battle: state([unit("ally-0", "Feekin", "ally")], [unit("enemy-0", "Goblin", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await settled(container);
    plays.length = 0;
    const hits = crit ? [0] : [0, 1, 2, 3];
    await rerender({
      battle: state([unit("ally-0", "Feekin", "ally")], [unit("enemy-0", "Goblin", "enemy", 60)], [
        ...opening,
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "feekin.fist-flurry" },
        ...hits.map((h) => ({ type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: h, amount: 10, crit, remainingHp: 100 - 10 * (h + 1) })),
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    await settled(container);
    return plays;
  }

  it("the crit's swish comes just before its kick - its own moment, not the flurry's", async () => {
    const p = await flurry(true);
    const swish = p.find((x) => x.cue === "spell.punch.swing"), kick = p.find((x) => x.cue === "spell.kick.heavy");
    expect(swish, "the wind-up").toBeDefined();
    expect(kick, "the kick").toBeDefined();
    // f20 -> f25 of a 1.3 s take is 108 ms; the flurry's f11 would be 303 ms ahead of it
    expect(kick!.t - swish!.t).toBeGreaterThan(40);
    // a frame of slack either way: under 260, the flurry's 303 is out
    expect(kick!.t - swish!.t).toBeLessThan(260);
  }, 40000);

  it("the flurry's swish before its first punch", async () => {
    const p = await flurry(false);
    const swish = p.find((x) => x.cue === "spell.punch.swing"), punch = p.find((x) => x.cue === "spell.fist.light");
    expect(swish).toBeDefined();
    expect(punch).toBeDefined();
    expect(punch!.t - swish!.t).toBeGreaterThan(40);
  }, 40000);
});
