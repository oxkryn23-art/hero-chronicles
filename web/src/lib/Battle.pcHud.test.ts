/**
 * The PC layout's battle HUD inside a fight (combat/PcBattleHud.svelte): on
 * with `pcHud` and absent without it; the server's turn order as its
 * diamonds; a one-target skill is picked first (1-3), then Tab picks a
 * target and Space casts on it through the same onSubmit a press on the
 * fighter uses; with nothing picked a press on an enemy is the basic attack,
 * and an area spell casts on its key; a skill's card shows while the pointer
 * is on its button; the shadow on a hovered target's bar is the server's
 * estimate at its average, and no box of numbers stands over it.
 */
import { render, fireEvent, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, afterEach } from "vitest";
import type { BattleState } from "./api";

vi.mock("./combat/BattleSpriteScene.svelte", async () => ({
  default: (await import("./combat/testStubs/HitBoxSceneStub.svelte")).default,
}));
const Battle = (await import("./Battle.svelte")).default;

const box = (left: number) => ({ left, top: 100, width: 80, height: 160, feet: 260, clip: "polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)" });
function state(): Extract<BattleState, { status: "awaiting" }> {
  return {
    status: "awaiting", turn: 3, actorId: "ally-0",
    availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
    actorSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single", remaining: 0 }],
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
    enemies: [
      { id: "enemy-0", name: "Witch", side: "enemy", hp: 50, maxHp: 100, atb: 0, alive: true, effects: [] },
      { id: "enemy-1", name: "Death Knight", side: "enemy", hp: 90, maxHp: 100, atb: 0, alive: true, effects: [] },
    ],
    wave: 1, lastWave: false, nextActorId: "enemy-1",
    turnOrder: ["enemy-1", "enemy-0", "ally-0"],
    damagePreview: { "knight.slash": { "enemy-0": { "enemy-0": { min: 41, max: 66, kills: false } }, "enemy-1": { "enemy-1": { min: 38, max: 61, kills: false } } } },
    log: [
      { type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Witch" }, { id: "enemy-1", name: "Death Knight" }] } as never,
      { type: "turn-start", turn: 3, unitId: "ally-0" } as never,
    ],
  } as unknown as Extract<BattleState, { status: "awaiting" }>;
}
afterEach(() => { delete (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes; });
/** A skill button of the PC HUD. They stand in the arc over the acting hero, drawn once its bars are measured (a frame after the fight settles). */
async function skillButton(root: HTMLElement, label: string): Promise<HTMLElement> {
  let el: HTMLElement | null = null;
  await waitFor(() => expect((el = root.querySelector<HTMLElement>(`.pcb .sk[aria-label="${label}"]`))).not.toBeNull());
  return el!;
}

/** Dispatches a real key event and answers whether its default was left alone (fireEvent answers nothing here). */
const keyLeftAlone = (el: Element, key: string) => el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

describe("Battle - the PC HUD", () => {
  it("is absent without pcHud", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const { container } = render(Battle, { props: { battle: state(), onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    expect(container.querySelector(".pcb")).toBeNull();
  });

  it("draws the pending actor and the server's turn order", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const { container } = render(Battle, { props: { battle: state(), pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const titles = [...container.querySelectorAll(".pcb .dia")].map((d) => d.getAttribute("title"));
    expect(titles).toEqual(["Knight - acting now", "Death Knight - in 1 turn", "Witch - in 2 turns", "Knight - in 3 turns"]);
  });

  // 2026-10-23: auto steps on the server's clock, so a long fight is "finished"
  // while the screen still plays its last turns - the HUD went for all of them.
  it("stays while a finished fight still plays its last turns, and goes with the result", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const first = state();
    const { container, rerender } = render(Battle, { props: { battle: first, pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".pcb .plate")).toHaveLength(1));
    const finished = {
      status: "finished",
      result: {
        outcome: "lose", turns: 6,
        log: [
          ...first.log,
          { type: "skill-used", turn: 3, sourceId: "ally-0", skillId: "knight.slash", targetIds: ["enemy-0"] },
          { type: "damage", turn: 3, sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 10, crit: false, remainingHp: 40 },
          { type: "turn-start", turn: 4, unitId: "enemy-1" },
          { type: "skill-used", turn: 4, sourceId: "enemy-1", skillId: "dk.cleave", targetIds: ["ally-0"] },
          { type: "damage", turn: 4, sourceId: "enemy-1", targetId: "ally-0", hitIndex: 0, amount: 60, crit: false, remainingHp: 40 },
          { type: "turn-start", turn: 5, unitId: "enemy-0" },
          { type: "skill-used", turn: 5, sourceId: "enemy-0", skillId: "witch.hex", targetIds: ["ally-0"] },
          { type: "damage", turn: 5, sourceId: "enemy-0", targetId: "ally-0", hitIndex: 0, amount: 40, crit: false, remainingHp: 0 },
          { type: "unit-defeated", turn: 5, unitId: "ally-0" },
          { type: "battle-end", outcome: "lose" },
        ],
        finalState: [
          { id: "ally-0", name: "Knight", side: "ally", hp: 0, maxHp: 100, alive: false },
          { id: "enemy-0", name: "Witch", side: "enemy", hp: 40, maxHp: 100, alive: true },
          { id: "enemy-1", name: "Death Knight", side: "enemy", hp: 90, maxHp: 100, alive: true },
        ],
        survivors: { allies: [], enemies: ["enemy-0", "enemy-1"] },
      },
      rewards: {
        outcome: "lose", rewards: { gold: 5, xp: 1, scrolls: 0, items: {}, gear: [] }, dropLog: [],
        playerLevelUps: [], heroLevelUps: [], heroXp: [], energySpent: 6,
      },
    } as unknown as BattleState;
    await rerender({ battle: finished, pcHud: true, onSubmit: () => {}, onExit: () => {} });
    // the server's word is in, the screen is still playing it: the HUD stays, with its plate
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).not.toBeNull());
    expect(container.querySelector(".chestreward")).toBeNull();
    expect(container.querySelector(".pcb")).not.toBeNull();
    expect(container.querySelectorAll(".pcb .plate").length).toBe(1);
    // the fight is still on screen: the page's Tab and Space walk to no button around it
    const beside = document.body.appendChild(document.createElement("button"));
    try {
      expect(keyLeftAlone(beside, "Tab")).toBe(false);
      expect(keyLeftAlone(beside, " ")).toBe(false);
      // played out: the result, and the HUD gone with it
      await waitFor(() => expect(container.querySelector(".chestreward")).not.toBeNull(), { timeout: 20_000 });
      expect(container.querySelector(".pcb")).toBeNull();
      // and the result's buttons take their keys again
      expect(keyLeftAlone(beside, "Tab")).toBe(true);
      expect(keyLeftAlone(beside, " ")).toBe(true);
    } finally { beside.remove(); }
  }, 30_000);

  it("sets each skill it has in a tile, with no colour of the hero's element on it", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const b = state();
    b.allies = [{ ...b.allies[0]!, element: "ice" }] as typeof b.allies;
    const { container } = render(Battle, { props: { battle: b, pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".pcb .arc .sk .sia")).not.toBeNull());
    const tile = container.querySelector<HTMLElement>(".pcb .arc .sk .sia")!;
    expect(tile.style.getPropertyValue("--el")).toBe("");
    expect(tile.querySelector(".line")).not.toBeNull();
    // the locked slots have no socket, only their padlock
    expect(container.querySelectorAll(".pcb .arc .sk .sia")).toHaveLength(1);
  });

  it("puts a plate under every ally with the server's HP, and the skills over the one acting", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const b = state();
    b.allies = [
      { ...b.allies[0]!, hp: 73, maxHp: 140 },
      { id: "ally-1", name: "Cleric", side: "ally", hp: 37, maxHp: 120, atb: 0, alive: true, effects: [] },
    ] as typeof b.allies;
    b.turnOrder = ["enemy-1", "ally-1", "ally-0"];
    const { container } = render(Battle, { props: { battle: b, pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".pcb .plate")).toHaveLength(2));
    const plates = [...container.querySelectorAll(".pcb .plate")].map((p) => p.textContent!.replace(/\s+/g, " ").trim());
    // HP as the bars show it, out of the server's maxHp - numbers only the server's state holds
    expect(plates).toEqual(["K Knight 73 / 140 NOW", "C Cleric 37 / 120 IN2"]);
    expect(container.querySelector(".pcb .plate.now")?.textContent).toContain("Knight");
    // the acting hero's three skill slots, in the arc over its bars
    expect([...container.querySelectorAll(".pcb .arc .sk")].map((k) => k.getAttribute("aria-label"))).toEqual(["Slash", "Skill 2 locked", "Skill 3 locked"]);
  });

  it("lets a press through the skills it is not aiming with: once a skill waits for its target, the others pass presses to the figure under them", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const { container } = render(Battle, { props: { battle: state(), pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    await skillButton(container, "Slash");
    const through = () => [...container.querySelectorAll(".pcb .arc .sk")].map((k) => `${k.getAttribute("aria-label")}:${k.classList.contains("through")}`);
    // nothing picked: every skill takes its press
    expect(through()).toEqual(["Slash:false", "Skill 2 locked:false", "Skill 3 locked:false"]);
    await fireEvent.keyDown(window, { key: "1" });
    // Slash waits for its target: the picked one still takes a press (it cancels), the others let it through
    await waitFor(() => expect(through()).toEqual(["Slash:false", "Skill 2 locked:true", "Skill 3 locked:true"]));
  });

  it("casts the picked skill on the target Tab picked when Space is pressed, through onSubmit", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const calls: Array<[string, string]> = [];
    const { container } = render(Battle, { props: { battle: state(), pcHud: true, onSubmit: (s: string, t: string) => calls.push([s, t]), onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.keyDown(window, { key: "Tab" });
    await fireEvent.keyDown(window, { key: "Tab" });
    await waitFor(() => expect(container.querySelector(".pcb .tgt")?.textContent).toBe("Death Knight"));
    await fireEvent.keyDown(window, { key: " " });
    expect(calls).toEqual([["knight.slash", "enemy-1"]]);
  });

  it("casts with Space on the target under the pointer when Tab has picked none", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const calls: Array<[string, string]> = [];
    const { container } = render(Battle, { props: { battle: state(), pcHud: true, onSubmit: (s: string, t: string) => calls.push([s, t]), onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.pointerEnter(container.querySelector('.hit[data-hit-id="enemy-1"]')!);
    await fireEvent.keyDown(window, { key: " " });
    expect(calls).toEqual([["knight.slash", "enemy-1"]]);
  });

  it("fires the basic attack at an enemy pressed with nothing picked - its shadow on hover, Tab and Space too - and nothing at an ally", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "ally-0": box(400), "enemy-0": box(100), "enemy-1": box(240) };
    const calls: Array<[string, string]> = [];
    const s = state();
    // the basic attack is the panel's first skill, whatever the template calls it
    s.availableSkills = [{ id: "knight.cleave", name: "Cleave", cooldown: 0, targetType: "enemy-single" }] as typeof s.availableSkills;
    s.actorSkills = [{ id: "knight.cleave", name: "Cleave", cooldown: 0, targetType: "enemy-single", remaining: 0 }] as typeof s.actorSkills;
    s.damagePreview = { "knight.cleave": { "enemy-1": { "enemy-1": { min: 38, max: 61, kills: false } } } };
    const { container } = render(Battle, { props: { battle: s, pcHud: true, onSubmit: (sk: string, t: string) => calls.push([sk, t]), onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const hit = (id: string) => container.querySelector(`.hit[data-hit-id="${id}"]`)!;
    // an ally takes nothing
    await fireEvent.click(hit("ally-0"));
    expect(calls).toEqual([]);
    // the hovered enemy's bar shows the basic attack's shadow: 90 / 100, 38 ~ 61 -> 49.5 off
    await fireEvent.pointerEnter(hit("enemy-1"));
    await waitFor(() => expect(shadowOf(container, "enemy-1")).toEqual([40.5, 49.5]));
    await fireEvent.click(hit("enemy-1"));
    expect(calls).toEqual([["knight.cleave", "enemy-1"]]);
    await fireEvent.pointerLeave(hit("enemy-1"));
    // Tab picks an enemy, Space casts the basic attack there
    await fireEvent.keyDown(window, { key: "Tab" });
    await waitFor(() => expect(container.querySelector(".pcb .tgt")?.textContent).toBe("Witch"));
    await fireEvent.keyDown(window, { key: " " });
    expect(calls).toEqual([["knight.cleave", "enemy-1"], ["knight.cleave", "enemy-0"]]);
  });

  it("shows a skill's card while the pointer is on its button, before any press: reach, cooldown and what it does", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const s = state();
    // Emberflen's Quick Shot: only the fire variant's own data makes its debuff a burn
    s.availableSkills = [{ id: "emberflen.quick-shot", name: "Quick Shot", cooldown: 0, targetType: "enemy-single" }] as typeof s.availableSkills;
    s.actorSkills = [{ id: "emberflen.quick-shot", name: "Quick Shot", cooldown: 0, targetType: "enemy-single", remaining: 0 }] as typeof s.actorSkills;
    const calls: Array<[string, string]> = [];
    const { container } = render(Battle, { props: { battle: s, pcHud: true, onSubmit: (sk: string, t: string) => calls.push([sk, t]), onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const shot = await skillButton(container, "Quick Shot");
    expect(container.querySelector(".pcb .tip")).toBeNull();
    await fireEvent.pointerEnter(shot);
    await waitFor(() => expect(container.querySelector(".pcb .tip .tn")?.textContent).toBe("Quick Shot"));
    expect(container.querySelector(".pcb .tip .meta")?.textContent).toBe("Single target · No cooldown");
    expect(container.querySelector(".pcb .tip .desc")?.textContent).toBe("Hits one enemy for normal damage. Small chance to burn the target for 3 turns.");
    expect(container.querySelector(".pcb .tip .tags")).toBeNull();
    expect(calls).toEqual([]);
    await fireEvent.pointerLeave(shot);
    await waitFor(() => expect(container.querySelector(".pcb .tip")).toBeNull());
  });

  it("keeps the pick while the same turn's state arrives again, and drops it on the next turn", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const calls: Array<[string, string]> = [];
    const props = { battle: state(), pcHud: true, onSubmit: (s: string, t: string) => calls.push([s, t]), onExit: () => {} };
    const { container, rerender } = render(Battle, { props });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const picked = () => container.querySelector('.pcb .sk[aria-label="Slash"]')?.classList.contains("sel");
    await fireEvent.keyDown(window, { key: "1" });
    await waitFor(() => expect(picked()).toBe(true));
    // a ranked poll: a new object, the same turn
    await rerender({ ...props, battle: state() });
    await new Promise((r) => setTimeout(r, 50));
    expect(picked()).toBe(true);
    await fireEvent.pointerEnter(container.querySelector('.hit[data-hit-id="enemy-1"]')!);
    await fireEvent.keyDown(window, { key: " " });
    expect(calls).toEqual([["knight.slash", "enemy-1"]]);
    // picked again, then the next turn: gone
    await fireEvent.keyDown(window, { key: "1" });
    await waitFor(() => expect(picked()).toBe(true));
    const next = state();
    next.turn = 4;
    await rerender({ ...props, battle: next });
    await waitFor(() => expect(picked()).toBe(false));
  });

  it("keeps the phone's quick attack: without pcHud a press on an enemy casts the basic attack", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const calls: Array<[string, string]> = [];
    const { container } = render(Battle, { props: { battle: state(), onSubmit: (s: string, t: string) => calls.push([s, t]), onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    await fireEvent.click(container.querySelector('.hit[data-hit-id="enemy-0"]')!);
    expect(calls).toEqual([["knight.slash", "enemy-0"]]);
  });

  it("draws no box of numbers over a hovered target", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const { container } = render(Battle, { props: { battle: state(), pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.pointerEnter(container.querySelector('.hit[data-hit-id="enemy-0"]')!);
    await waitFor(() => expect(container.querySelector(".hpshade")).not.toBeNull());
    expect(container.querySelector(".pcb")!.textContent).not.toMatch(/41|66|KILL|crit/);
  });

  it("shades the average HP the hovered target would lose on its own bar, and nowhere else", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const { container } = render(Battle, { props: { battle: state(), pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.pointerEnter(container.querySelector('.hit[data-hit-id="enemy-1"]')!);
    const bar = () => container.querySelector('.fighter[data-unit-id="enemy-1"] .hpbar');
    await waitFor(() => expect(bar()?.querySelector(".hpshade")).not.toBeNull());
    // the Death Knight has 90 / 100 and Slash takes 38 ~ 61: on average 49.5, leaving 40.5
    expect(shadowOf(container, "enemy-1")).toEqual([40.5, 49.5]);
    // one span: no second part for a crit
    expect(bar()!.querySelectorAll(".hpshade")).toHaveLength(1);
    expect(container.querySelector('.fighter[data-unit-id="enemy-0"] .hpshade')).toBeNull();
    await fireEvent.pointerLeave(container.querySelector('.hit[data-hit-id="enemy-1"]')!);
    await waitFor(() => expect(bar()?.querySelector(".hpshade")).toBeNull());
  });

  it("names an enemy's cast in the log by the server's name", { timeout: 30000 }, async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const st = state();
    st.log = [
      st.log[0]!,
      { type: "turn-start", turn: 2, unitId: "enemy-0" } as never,
      { type: "skill-used", turn: 2, sourceId: "enemy-0", skillId: "witch.hex", targetIds: ["ally-0"] } as never,
      { type: "turn-start", turn: 3, unitId: "ally-0" } as never,
    ];
    (st as { skillNames?: Record<string, string> }).skillNames = { "witch.hex": "Hex Bolt" };
    const { container } = render(Battle, { props: { battle: st, pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    // the replay plays the enemy's turn first; its line shows once the screen has reached the next turn
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
    await fireEvent.keyDown(window, { key: "l" });
    await waitFor(() => expect(container.querySelector(".pcb .log ul")?.textContent).toContain("Witch casts Hex Bolt"));
  });
});

/** The shadow on one unit's bar (its own, or the boss bar), as drawn: [left %, width %], or null. */
function shadowOf(container: HTMLElement, id: string, bar = `.fighter[data-unit-id="${id}"] .hpbar`) {
  const p = container.querySelector(bar)?.querySelector<HTMLElement>(".hpshade");
  return p ? [parseFloat(p.style.left), parseFloat(p.style.width)] : null;
}
const withQuake = () => {
  const s = state();
  s.availableSkills.push({ id: "knight.quake", name: "Quake", cooldown: 3, targetType: "all-enemies" } as never);
  (s.actorSkills as unknown[]).push({ id: "knight.quake", name: "Quake", cooldown: 3, targetType: "all-enemies", remaining: 0 });
  const both = { "enemy-0": { min: 20, max: 30, kills: false }, "enemy-1": { min: 25, max: 40, kills: false } };
  s.damagePreview!["knight.quake"] = { "enemy-0": both, "enemy-1": both };
  return s;
};
const boxes = () => { (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) }; };

describe("Battle - the PC HUD's shadow, beyond the aimed bar", () => {
  it("shades every unit the aimed cast hits", async () => {
    boxes();
    const s = state();
    // a basic attack that hits every enemy: aimed at the Witch, the Death Knight's bar is shaded too
    s.damagePreview = { "knight.slash": { "enemy-0": { "enemy-0": { min: 41, max: 66, kills: false }, "enemy-1": { min: 38, max: 61, kills: false } } } };
    const { container } = render(Battle, { props: { battle: s, pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.pointerEnter(container.querySelector('.hit[data-hit-id="enemy-0"]')!);
    // the Witch 50 / 100, 41 ~ 66: on average 53.5, the whole bar
    await waitFor(() => expect(shadowOf(container, "enemy-0")).toEqual([0, 50]));
    // Death Knight 90 / 100, 38 ~ 61: on average 49.5
    expect(shadowOf(container, "enemy-1")).toEqual([40.5, 49.5]);
  });

  it("shades every enemy an area spell hits while the pointer is on its button, and stops off it", async () => {
    boxes();
    const { container } = render(Battle, { props: { battle: withQuake(), pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const quake = await skillButton(container, "Quake");
    await fireEvent.pointerEnter(quake);
    // the Witch 50, 20 ~ 30: 25 on average; the Death Knight 90, 25 ~ 40: 32.5
    await waitFor(() => expect(shadowOf(container, "enemy-0")).toEqual([25, 25]));
    expect(shadowOf(container, "enemy-1")).toEqual([57.5, 32.5]);
    await fireEvent.pointerLeave(quake);
    await waitFor(() => expect(container.querySelector(".hpshade")).toBeNull());
  });

  it("casts an area spell on its key and on its button, with no target to pick", async () => {
    boxes();
    const calls: Array<[string, string]> = [];
    const { container } = render(Battle, { props: { battle: withQuake(), pcHud: true, onSubmit: (s: string, t: string) => calls.push([s, t]), onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const quake = await skillButton(container, "Quake");
    await fireEvent.keyDown(window, { key: "2" });
    expect(calls).toEqual([["knight.quake", "enemy-0"]]);
    expect(quake.classList.contains("sel")).toBe(false);
    await fireEvent.click(quake);
    expect(calls).toEqual([["knight.quake", "enemy-0"], ["knight.quake", "enemy-0"]]);
  });

  it("draws nothing for a cast the server gives no range - with no PvP settings loaded here", async () => {
    boxes();
    // the server's answer for a skill-checked cast: no entry, the id in unrangedSkills (src/engine/preview.ts);
    // no checkFor - the client has not loaded the PvP settings (a direct start, a reload mid-fight)
    const s = withQuake();
    delete s.damagePreview!["knight.slash"];
    delete s.damagePreview!["knight.quake"];
    (s as { unrangedSkills?: string[] }).unrangedSkills = ["knight.slash", "knight.quake"];
    const { container } = render(Battle, { props: { battle: s, pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.pointerEnter(container.querySelector('.hit[data-hit-id="enemy-1"]')!);
    await fireEvent.keyDown(window, { key: "Tab" });
    await new Promise((r) => setTimeout(r, 50));
    expect(container.querySelector(".hpshade")).toBeNull();
    await fireEvent.pointerEnter(await skillButton(container, "Quake"));
    await new Promise((r) => setTimeout(r, 50));
    expect(container.querySelector(".hpshade")).toBeNull();
  });

  it("obeys the server's flag, and only it", async () => {
    boxes();
    // flagged by the server with its numbers still beside it: the flag wins, no shadow and no number
    const flagged = withQuake();
    (flagged as { unrangedSkills?: string[] }).unrangedSkills = ["knight.slash", "knight.quake"];
    const a = render(Battle, { props: { battle: flagged, pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(a.container.querySelector(".battle.seqlock")).toBeNull());
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.pointerEnter(a.container.querySelector('.hit[data-hit-id="enemy-1"]')!);
    await fireEvent.pointerEnter(await skillButton(a.container, "Quake"));
    await new Promise((r) => setTimeout(r, 50));
    expect(a.container.querySelector(".hpshade")).toBeNull();
    a.unmount();
    // the server ranged it: it is drawn - the client has no rule of its own about it
    const b = render(Battle, { props: { battle: withQuake(), pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(b.container.querySelector(".battle.seqlock")).toBeNull());
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.pointerEnter(b.container.querySelector('.hit[data-hit-id="enemy-1"]')!);
    await waitFor(() => expect(shadowOf(b.container, "enemy-1")).toEqual([40.5, 49.5]));
    await fireEvent.pointerLeave(b.container.querySelector('.hit[data-hit-id="enemy-1"]')!);
    await fireEvent.pointerEnter(await skillButton(b.container, "Quake"));
    await waitFor(() => expect(shadowOf(b.container, "enemy-1")).toEqual([57.5, 32.5]));
  });
});

// The tutorial's fight on the PC layout is this HUD (the developer,
// 2026-10-19): its steps point at the PC HUD's own SPEED and first skill, and
// it is played by pointer only - a skill picked by key would leave the step
// waiting for a press that never comes, with the enemies held.
describe("Battle - the PC HUD in the tutorial's fight", () => {
  const rect = (el: HTMLElement) => { el.getBoundingClientRect = () => ({ left: 10, top: 10, right: 60, bottom: 60, width: 50, height: 50, x: 10, y: 10, toJSON() {} }); return el; };

  it("registers battle-skill0 on its first skill and battle-speedrow on SPEED", async () => {
    const { probeTarget } = await import("./tutorial/targets");
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const { container } = render(Battle, { props: { battle: state(), pcHud: true, tutorialFight: true, onSubmit: () => {}, onExit: () => {} } });
    const skill = rect(await skillButton(container, "Slash"));
    expect(probeTarget("battle-skill0", () => skill)).not.toBeNull();
    const speed = rect([...container.querySelectorAll<HTMLElement>(".pcb .ctrl button")].find((b) => /SPEED/.test(b.textContent ?? ""))!);
    expect(probeTarget("battle-speedrow", () => speed)).not.toBeNull();
    // the locked slots are not the skill step's target
    const locked = rect(container.querySelector<HTMLElement>('.pcb .sk[aria-label="Skill 2 locked"]')!);
    expect(probeTarget("battle-skill0", () => locked)).toBeNull();
  });

  it("takes no skill key, and hides its line of keys", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const onSubmit = vi.fn();
    const { container } = render(Battle, { props: { battle: state(), pcHud: true, tutorialFight: true, onSubmit, onExit: () => {} } });
    const slash = await skillButton(container, "Slash");
    await fireEvent.keyDown(window, { key: "1" });
    expect(slash.classList.contains("sel")).toBe(false);
    expect(container.querySelector(".pcb .keys")).toBeNull();
    // a press still picks it
    await fireEvent.click(slash);
    await waitFor(() => expect(slash.classList.contains("sel")).toBe(true));
  });

  it("outside the tutorial the same key picks it, and the keys are listed", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const { container } = render(Battle, { props: { battle: state(), pcHud: true, onSubmit: () => {}, onExit: () => {} } });
    const slash = await skillButton(container, "Slash");
    await fireEvent.keyDown(window, { key: "1" });
    await waitFor(() => expect(slash.classList.contains("sel")).toBe(true));
    expect(container.querySelector(".pcb .keys")).not.toBeNull();
  });
});
// The chapter card over the fight (App's introVeil, 2026-10-19): the bars over
// the heads, the turn arrows and the HUD are hidden under it and fade in once it
// has gone. Since 2026-11-02 the card stands over the real scene: the map, the
// monsters and the heroes stay.
describe("Battle under the chapter card", () => {
  it("is veiled while the card shows, and unveils - once - when it goes", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const r = render(Battle, { props: { battle: state(), pcHud: true, introVeil: true, onSubmit: () => {}, onExit: () => {} } });
    const root = () => r.container.querySelector(".battle")!;
    expect(root().classList.contains("veiled")).toBe(true);
    expect(root().classList.contains("unveil")).toBe(false);
    await r.rerender({ battle: state(), pcHud: true, introVeil: false, onSubmit: () => {}, onExit: () => {} });
    await waitFor(() => expect(root().classList.contains("unveil")).toBe(true));
    expect(root().classList.contains("veiled")).toBe(false);
    await waitFor(() => expect(root().classList.contains("unveil")).toBe(false), { timeout: 2000 });
  });

  it("hides the bars over the heads, the turn arrows, the boss bar and both HUDs under the veil, and only those (the map and the figures stay)", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(__dirname, "Battle.svelte"), "utf8");
    const rule = /\.battle\.veiled ([^{]+)\{ opacity: 0; \}/.exec(src);
    expect(rule, "the veil's rule").not.toBeNull();
    const hidden = rule![1]!.split(",").map((s) => s.trim().replace(".battle.veiled ", ""));
    expect(hidden.sort()).toEqual([".barstack", ".bossbar", ".turnarrow img", ".tutarrow img", ":global(.combathudlayer)", ":global(.pcb)"]);
    // what comes back is what went: the same list fades in
    const back = /\.battle\.unveil ([^{]+)\{ animation: unveilIn/.exec(src);
    expect(back![1]!.split(",").map((s) => s.trim().replace(".battle.unveil ", "")).sort()).toEqual(hidden.sort());
    // nothing else in the component hides the field while veiled
    expect(src.match(/\.battle\.veiled /g)).toHaveLength(hidden.length);
  });

  it("keeps the figures on the page under the veil: the sprite layer and every fighter are there and not hidden", async () => {
    (globalThis as { __testHitBoxes?: unknown }).__testHitBoxes = { "enemy-0": box(100), "enemy-1": box(240) };
    const r = render(Battle, { props: { battle: state(), pcHud: true, introVeil: true, onSubmit: () => {}, onExit: () => {} } });
    expect(r.container.querySelector(".battle.veiled .fighters")).not.toBeNull();
    expect(r.container.querySelectorAll(".battle.veiled .fighters .fighter").length).toBeGreaterThan(0);
    expect(r.container.querySelectorAll(".battle.veiled .fighter .barstack").length).toBeGreaterThan(0);
  });
});
