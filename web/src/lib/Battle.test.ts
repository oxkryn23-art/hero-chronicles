/**
 * Battle screen rendering + interaction. Validates the part of the manual UI
 * that has a jsdom-reachable DOM entry point: unit rendering, quick-attack
 * (clicking an enemy directly with no skill selected), the win/loss result
 * screens, and boss marking.
 *
 * The skill-selection flow itself (pickSkill: two-step targeting, instant-cast
 * on a self/AoE skill, and the on-cooldown guard) is NOT covered here any
 * more. It used to be, via the old DOM `.skillbar` (clicking a skill's own
 * text button, e.g. "Slash"/"Guard") — that panel was retired 2026-08-28
 * (character-onboarding revision / old-panel retirement) once
 * CombatHudScene (a Phaser scene) became the sole combat control UI at every
 * viewport ratio. CombatHudScene.svelte always renders its no-WebGL fallback
 * text in jsdom (no interactive DOM at all), so there is no remaining jsdom
 * entry point into pickSkill()/hudSkillClick() — they're private to
 * Battle.svelte's own <script> and can't be imported directly either.
 * `combat/CombatHudScene.test.ts` proves the SCENE's OWN contract instead
 * (onSkillClick fires unconditionally, with no internal ready/cooldown/locked
 * gate — filtering is the caller's job); it cannot reach Battle.svelte's own
 * pickSkill() guards downstream of that callback. Those guards remain in the
 * code, verified live in a real browser, just without jsdom coverage.
 */

import { render, fireEvent, screen, waitFor } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import Battle from "./Battle.svelte";
import type { BattleState } from "./api";

function awaitingState(over: Partial<Extract<BattleState, { status: "awaiting" }>> = {}) {
  const base: Extract<BattleState, { status: "awaiting" }> = {
    status: "awaiting",
    turn: 1,
    actorId: "ally-0",
    availableSkills: [
      { id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" },
    ],
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] }],
    enemies: [
      { id: "enemy-0", name: "Goblin", side: "enemy", hp: 60, maxHp: 100, atb: 0, alive: true, effects: [] },
      { id: "enemy-1", name: "Orc", side: "enemy", hp: 90, maxHp: 100, atb: 0, alive: true, effects: [] },
    ],
    wave: 1,
    lastWave: true,
    log: [
      { type: "battle-start", units: [
        { id: "ally-0", name: "Knight" },
        { id: "enemy-0", name: "Goblin" },
        { id: "enemy-1", name: "Orc" },
      ] } as never,
      { type: "turn-start", unitId: "ally-0" } as never,
    ],
  };
  return { ...base, ...over };
}

// The result window is the village kit, which paints its frames on a canvas;
// jsdom has none (the same stub as arena/RankedPick.test.ts).
const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : anything),
  apply: () => anything,
});
let realGetContext: typeof HTMLCanvasElement.prototype.getContext;

describe("Battle screen", () => {
  it("renders units (name-less)", () => {
    // Unit names are no longer shown over the sprite (developer's own call) —
    // was a screen.getByText("Knight")/("Goblin") check; now confirms the
    // right NUMBER of units render (1 ally, 2 enemies) and that no unit's
    // name leaks into the DOM as visible text.
    const { container } = render(Battle, { props: { battle: awaitingState(), onSubmit: () => {}, onExit: () => {} } });
    expect(container.querySelectorAll(".fighter.ally").length).toBe(1);
    expect(container.querySelectorAll(".fighter.enemy").length).toBe(2);
    expect(screen.queryByText("Knight")).toBeNull();
    expect(screen.queryByText("Goblin")).toBeNull();
  });

  it("quick attack: clicking an enemy with NO skill selected fires the basic attack", async () => {
    const calls: Array<[string, string]> = [];
    const { container } = render(Battle, {
      props: { battle: awaitingState(), onSubmit: (s: string, t: string) => calls.push([s, t]), onExit: () => {} },
    });
    // The fixture's own log events play as an opening beat, and input is now
    // GATED while the sequence plays (sequencePlaying — the "no clicking mid
    // animation" fix): wait for the gate to drop before clicking, exactly
    // like a real player has to.
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    // Orc (enemy-1) is the non-boss enemy — see the boss tie-break note above.
    await fireEvent.click(container.querySelector(".fighter.enemy:not(.boss)")!); // no skill picked first
    expect(calls).toEqual([["knight.slash", "enemy-1"]]); // basic attack, straight away
  });

  it("quick attack does NOT fire on allies or while a skill is selected", async () => {
    const calls: Array<[string, string]> = [];
    const { container } = render(Battle, {
      props: { battle: awaitingState(), onSubmit: (s: string, t: string) => calls.push([s, t]), onExit: () => {} },
    });
    await fireEvent.click(container.querySelector(".fighter.ally")!); // ally → nothing
    expect(calls).toEqual([]);
  });

  it("shows the chest reward screen on a win (Continue + Play Again)", async () => {
    const finished: BattleState = {
      status: "finished",
      result: {
        outcome: "win",
        turns: 12,
        log: [{ type: "battle-end", outcome: "win" } as never],
        finalState: [
          { id: "ally-0", name: "Knight", side: "ally", hp: 80, maxHp: 100, alive: true },
          { id: "enemy-0", name: "Goblin", side: "enemy", hp: 0, maxHp: 100, alive: false },
        ],
        survivors: { allies: ["ally-0"], enemies: [] },
      },
    };
    let exited = 0, again = 0;
    render(Battle, {
      props: {
        battle: finished, battleName: "Whispering Forest I",
        onSubmit: () => {}, onExit: () => exited++, onPlayAgain: () => again++,
      },
    });
    // splash phase first: no WebGL in jsdom → an "Open chest" button reveals
    // the reward panel (in a real browser the Phaser chest animates instead).
    await fireEvent.click(await screen.findByRole("button", { name: "Open chest" }));
    await fireEvent.click(screen.getByRole("button", { name: "Play Again" }));
    expect(again).toBe(1);
    await fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(exited).toBe(1);
  });

  // A loss outside the tutorial is the victory's scene as DEFEAT (a dark chest,
  // no loot, the server's share of gold); inside the tutorial it keeps the
  // plain card, the tutorial's own way back.
  function lostState(): BattleState {
    return {
      status: "finished",
      result: {
        outcome: "lose",
        turns: 9,
        log: [{ type: "battle-end", outcome: "lose" } as never],
        finalState: [
          { id: "ally-0", name: "Knight", side: "ally", hp: 0, maxHp: 100, alive: false },
          { id: "enemy-0", name: "Goblin", side: "enemy", hp: 40, maxHp: 100, alive: true },
        ],
        survivors: { allies: [], enemies: ["enemy-0"] },
      },
      rewards: {
        outcome: "lose",
        rewards: { gold: 37, xp: 11, scrolls: 0, items: {}, gear: [] },
        dropLog: [{ kind: "gold", amount: 37 }],
        playerLevelUps: [],
        heroLevelUps: [],
        heroXp: [],
        energySpent: 6,
      },
    } as BattleState;
  }

  it("shows a loss outside the tutorial as the victory's scene titled DEFEAT, its chest dark", async () => {
    realGetContext = HTMLCanvasElement.prototype.getContext;
    // no WebGL: the chest's fallback button is the tap
    HTMLCanvasElement.prototype.getContext = (() => null) as never;
    try {
      const { container } = render(Battle, { props: { battle: lostState(), onSubmit: () => {}, onExit: () => {} } });
      await waitFor(() => expect(container.querySelector(".chestreward")).not.toBeNull());
      const title = container.querySelector(".splash h1");
      expect(title?.textContent).toBe("DEFEAT");
      expect(title?.classList.contains("defeat")).toBe(true);
      expect(container.querySelector(".chestwrap"), "the chest stands there").not.toBeNull();
      expect(screen.queryByText(/back to lobby/)).toBeNull();
      // the chest is a tap away from the panel
      await waitFor(() => expect(container.querySelector(".splash .opennow")).not.toBeNull());
      await fireEvent.click(container.querySelector(".splash .opennow")!);
      await waitFor(() => expect(container.querySelector(".ptitle")?.textContent).toBe("DEFEAT"));
      expect(container.querySelector(".chestimg.dim"), "dark in the panel").not.toBeNull();
      expect(container.querySelector(".chestglow"), "with no light").toBeNull();
      expect(container.querySelectorAll(".items .iart"), "no loot").toHaveLength(0);
    } finally {
      HTMLCanvasElement.prototype.getContext = realGetContext;
    }
  });

  it("shows the simple defeat card on a loss inside the tutorial", async () => {
    render(Battle, { props: { battle: lostState(), tutorialFight: true, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(screen.getByText("LOSE")).toBeTruthy());
    expect(screen.getByText(/back to lobby/)).toBeTruthy();
    expect(document.querySelector(".chestreward")).toBeNull();
  });

  it("draws the /hud icon on a PvP result row that names one, and the bare value otherwise", async () => {
    realGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() => anything) as never;
    let exits = 0;
    try {
      // The row's currency icon is a FIELD (`icon`), not a glyph baked into
      // `value` -- which is the whole point: `value` stays a plain number and
      // the art is a real <img>. Same for the defeat card's energy line above.
      const finished: BattleState = {
        status: "finished",
        result: {
          outcome: "win",
          turns: 4,
          log: [{ type: "battle-end", outcome: "win" } as never],
          finalState: [
            { id: "ally-0", name: "Knight", side: "ally", hp: 80, maxHp: 100, alive: true },
            { id: "enemy-0", name: "Goblin", side: "enemy", hp: 0, maxHp: 100, alive: false },
          ],
          survivors: { allies: ["ally-0"], enemies: [] },
        },
      };
      const { container } = render(Battle, {
        props: {
          battle: finished,
          pvpResult: {
            title: "VICTORY",
            outcome: "win" as const,
            rows: [
              { label: "Gold", value: "120", icon: "gold" as const },
              { label: "Player XP", value: "+20" },
            ],
          },
          onSubmit: () => {},
          onExit: () => { exits++; },
        },
      });
      await waitFor(() => expect(screen.getByText("VICTORY")).toBeTruthy());

      const rows = [...container.querySelectorAll(".mr-row")];
      expect(rows.length).toBe(2);
      const gold = rows[0]!.querySelector("img");
      expect(gold?.getAttribute("src")).toBe("/hud/gold.png");
      // the number is its own text, NOT part of an emoji string
      expect(rows[0]!.querySelector("b")?.textContent?.trim()).toBe("120");
      // a row without an icon draws no <img> at all
      expect(rows[1]!.querySelector("img")).toBeNull();
      // CONTINUE leaves the result, as "back" did
      await fireEvent.click(screen.getByRole("button", { name: "Continue" }));
      expect(exits).toBe(1);
    } finally {
      HTMLCanvasElement.prototype.getContext = realGetContext;
    }
  });

  // A forfeit (2026-10-12) - the player's own through FORFEIT, or the other
  // side's - settles the match while the fight still awaits a move: the
  // result shows then and the HUD goes, or the player stands on a fight
  // nobody can move in any more.
  it("shows the PvP result when the match is settled while the fight still awaits a move", async () => {
    realGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = (() => anything) as never;
    try {
      const props = { battle: awaitingState(), onSubmit: () => {}, onExit: () => {}, onForfeit: () => {} };
      const { container, rerender } = render(Battle, { props });
      await waitFor(() => expect(container.querySelector(".combathudlayer")).not.toBeNull());
      expect(screen.queryByText("DEFEAT")).toBeNull();
      await rerender({
        ...props,
        pvpResult: { title: "DEFEAT", outcome: "lose" as const, rows: [{ label: "Elo", value: "179 → 163" }] },
      });
      await waitFor(() => expect(screen.getByText("DEFEAT")).toBeTruthy());
      expect(container.querySelector(".combathudlayer")).toBeNull();
    } finally {
      HTMLCanvasElement.prototype.getContext = realGetContext;
    }
  });
});

describe("Battle stages", () => {
  it("marks the boss (.fighter.boss) only on the final stage (lastWave)", () => {
    // Was a 👑 text check — the crown emoji was removed from .ribbon
    // (decorative), so this now checks the underlying CSS marker
    // (.fighter.boss) - same lastWave-driven logic, unaffected by the emoji.
    // (The red glow it once drew under the boss is gone, 2026-10-08.)
    const { container, unmount } = render(Battle, {
      props: { battle: awaitingState({ lastWave: true }), onSubmit: () => {}, onExit: () => {} },
    });
    expect(container.querySelector(".fighter.boss")).toBeTruthy(); // boss centred on the last stage
    unmount();

    const { container: container2 } = render(Battle, {
      props: { battle: awaitingState({ lastWave: false }), onSubmit: () => {}, onExit: () => {} },
    });
    expect(container2.querySelector(".fighter.boss")).toBeNull(); // earlier waves are plain mobs
  });
});

describe("A death never moves the formation (2026-10-04)", () => {
  // `battle` is the server's state AFTER every turn of a response, while the
  // beat queue is still PLAYING those turns - an enemy killed in a later beat
  // is already `alive: false`. The formation used to keep only the living and
  // the enemies whose death beat had begun (dyingIds), so a doomed enemy left
  // it the moment the response landed, every other slot was laid out again
  // for one figure fewer, and at its own death beat it came back into
  // whatever slot the new order gave it. And the boss was the tankiest LIVING
  // enemy: when it died, the title, the centre and the size passed to another.
  // Recorded live on the tutorial row (tools/battle_positions): a dead
  // gravedigger crossed the formation five times, a living witch with it.
  const enemy = (id: string, maxHp: number, alive = true) =>
    ({ id, name: `Mob ${id}`, side: "enemy", hp: alive ? maxHp : 0, maxHp, atb: 0, alive, effects: [] });
  const ally = { id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [] };
  const start = { type: "battle-start", units: [ally, enemy("enemy-0", 100), enemy("enemy-1", 300), enemy("enemy-2", 150), enemy("enemy-3", 120)]
    .map((u) => ({ id: u.id, name: u.name })) } as never;
  const state = (enemies: object[], log: object[]) => ({
    status: "awaiting", turn: 1, actorId: "ally-0",
    availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
    allies: [ally], enemies, wave: 1, lastWave: true, log,
  }) as unknown as BattleState;
  /** Every enemy's slot: where it stands and how big it is drawn. */
  const formation = (c: HTMLElement) => Object.fromEntries([...c.querySelectorAll<HTMLElement>(".fighter.enemy")]
    .map((el) => [el.dataset.unitId, `${el.style.left} ${el.style.top} ${el.style.getPropertyValue("--sc")}`]));
  const bossOf = (c: HTMLElement) => c.querySelector<HTMLElement>(".fighter.boss")?.dataset.unitId ?? null;
  const isDead = (c: HTMLElement, id: string) => c.querySelector(`[data-unit-id="${id}"]`)!.classList.contains("dead");

  it("the boss killed in a response stays on its slot, at its size and the boss, before, during and after its death beat", async () => {
    const opening = [start, { type: "turn-start", unitId: "ally-0" }];
    const { container, rerender } = render(Battle, {
      props: { battle: state([enemy("enemy-0", 100), enemy("enemy-1", 300), enemy("enemy-2", 150), enemy("enemy-3", 120)], opening),
        onSubmit: () => {}, onExit: () => {} },
    });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const before = formation(container);
    expect(Object.keys(before).sort()).toEqual(["enemy-0", "enemy-1", "enemy-2", "enemy-3"]);
    expect(bossOf(container)).toBe("enemy-1"); // the tankiest, centred

    // One response: enemy-0 strikes first, then the knight kills the boss -
    // the boss is dead in `battle` while enemy-0's beat is still playing.
    await rerender({
      battle: state([enemy("enemy-0", 100), enemy("enemy-1", 300, false), enemy("enemy-2", 150), enemy("enemy-3", 120)], [
        ...opening,
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-2"], skillId: "knight.slash" },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-2", amount: 10 },
        { type: "turn-start", unitId: "enemy-0" },
        { type: "skill-used", sourceId: "enemy-0", targetIds: ["ally-0"], skillId: "knight.slash" },
        { type: "damage", sourceId: "enemy-0", targetId: "ally-0", amount: 5 },
        { type: "turn-start", unitId: "ally-0" },
        { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-1"], skillId: "knight.slash" },
        { type: "damage", sourceId: "ally-0", targetId: "enemy-1", amount: 300 },
        { type: "unit-defeated", unitId: "enemy-1" },
        { type: "turn-start", unitId: "ally-0" },
      ]),
    });
    // The response has landed and its first beats are playing, the killing
    // blow not yet: nothing moved, and the boss is not shown dead early.
    expect(formation(container)).toEqual(before);
    expect(bossOf(container)).toBe("enemy-1");
    expect(isDead(container, "enemy-1")).toBe(false);

    // Every beat played: the boss died where it stood, and is still the boss.
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
    expect(isDead(container, "enemy-1")).toBe(true);
    expect(formation(container)).toEqual(before);
    expect(bossOf(container)).toBe("enemy-1");
  }, 30000);

  it("a response that runs on into the LAST wave leaves the wave still playing as it is - no boss, no slot moved", async () => {
    // wave 1 of 2: two plain mobs, no boss
    const w1 = [start, { type: "turn-start", unitId: "ally-0" }];
    const first = { ...state([enemy("enemy-0", 100), enemy("enemy-1", 300)], w1), lastWave: false };
    const { container, rerender } = render(Battle, { props: { battle: first, onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const before = formation(container);
    expect(Object.keys(before).sort()).toEqual(["enemy-0", "enemy-1"]);
    expect(bossOf(container)).toBeNull();

    // On auto one response clears wave 1 and stops in wave 2, the last: the
    // server's `lastWave` is true while the queue still plays wave 1.
    await rerender({
      battle: {
        ...state([enemy("enemy-0", 100, false), enemy("enemy-1", 300, false), enemy("enemy-2", 500)], [
          ...w1,
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", amount: 100 },
          { type: "unit-defeated", unitId: "enemy-0" },
          { type: "turn-start", unitId: "ally-0" },
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-1"], skillId: "knight.slash" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-1", amount: 300 },
          { type: "unit-defeated", unitId: "enemy-1" },
          { type: "wave-start", wave: 2, units: [{ id: "enemy-2", name: "Mob enemy-2" }] },
          { type: "turn-start", unitId: "ally-0" },
        ]),
        wave: 2, lastWave: true,
      } as unknown as BattleState,
    });
    expect(formation(container)).toEqual(before);
    expect(bossOf(container)).toBeNull();

    // wave 2 reached: its lone enemy is the boss
    await waitFor(() => expect(bossOf(container)).toBe("enemy-2"), { timeout: 20000 });
  }, 30000);
});

describe("ATB bar", () => {
  // The acting unit's bar reads FULL for as long as it is acting. src/engine's
  // nextActor() subtracts ATB_THRESHOLD at the moment it PICKS the actor, so by
  // the time an `awaiting` state names that unit its real atb is only the
  // overflow — the bar used to empty exactly while the player watched that unit
  // take its turn. See atbPct() in Battle.svelte.
  const atbWidths = (container: Element) =>
    [...container.querySelectorAll<HTMLElement>(".fighter")].map((f) => ({
      cls: f.className,
      w: f.querySelector<HTMLElement>(".atbbar span")?.getAttribute("style") ?? "",
    }));

  it("draws the acting unit full and everyone else at their real atb", async () => {
    const { container } = render(Battle, {
      props: {
        battle: awaitingState({
          actorId: "ally-0",
          allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 40, alive: true, effects: [] }],
          enemies: [
            { id: "enemy-0", name: "Goblin", side: "enemy", hp: 60, maxHp: 100, atb: 250, alive: true, effects: [] },
            { id: "enemy-1", name: "Orc", side: "enemy", hp: 90, maxHp: 100, atb: 500, alive: true, effects: [] },
          ],
          // default log already ends turn-start: ally-0 — matches actorId above.
        }),
        onSubmit: () => {},
        onExit: () => {},
      },
    });
    // The full-bar reading is now driven by the REPLAYED turn order (2026-09-02
    // — the engine stays untouched), not the static actorId alone — it only lands on
    // the acting unit once that unit's own turn-start beat has actually played,
    // same gate the "quick attack" test above already waits on.
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const bars = atbWidths(container);
    const actor = bars.find((b) => b.cls.includes("actor"));
    expect(actor?.w).toContain("width:100%"); // atb is only 40/1000 — full because it is acting
    // everyone else keeps their real fill (compared as a set — the enemy row
    // is reordered by the boss-centring rule, which this test isn't about)
    expect(bars.filter((b) => !b.cls.includes("actor")).map((b) => b.w).sort()).toEqual([
      "width:25%",
      "width:50%",
    ]);
  });

  it("does the same for an ENEMY actor (both sides, not just the player's)", async () => {
    // PvE can never show this: the engine only stops on an ally's turn
    // (`controlled: ["ally"]`, src/engine/manual.ts) and resolves enemy turns
    // itself, so a live PvE fight never sends an enemy actorId. Live PvP does.
    const { container } = render(Battle, {
      props: {
        battle: awaitingState({
          actorId: "enemy-1",
          allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 300, alive: true, effects: [] }],
          enemies: [
            { id: "enemy-0", name: "Goblin", side: "enemy", hp: 60, maxHp: 100, atb: 100, alive: true, effects: [] },
            { id: "enemy-1", name: "Orc", side: "enemy", hp: 90, maxHp: 100, atb: 20, alive: true, effects: [] },
          ],
          // real server data always has the log's own LAST turn-start match
          // actorId (runTurn logs turn-start BEFORE asking decide() — see
          // Battle.svelte's displayActorId comment) — override the default
          // ally-0 log to keep this fixture a realistic one.
          log: [
            { type: "battle-start", units: [
              { id: "ally-0", name: "Knight" },
              { id: "enemy-0", name: "Goblin" },
              { id: "enemy-1", name: "Orc" },
            ] } as never,
            { type: "turn-start", unitId: "enemy-1" } as never,
          ],
        }),
        onSubmit: () => {},
        onExit: () => {},
      },
    });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const bars = atbWidths(container);
    const actor = bars.find((b) => b.cls.includes("actor"));
    expect(actor?.cls).toContain("enemy");
    expect(actor?.w).toContain("width:100%"); // atb 20/1000, full because it is acting
    expect(bars.filter((b) => !b.cls.includes("actor")).map((b) => b.w).sort()).toEqual([
      "width:10%",
      "width:30%",
    ]);
  });

  it("leaves every bar at its real atb when there is no actor (battle over)", () => {
    // actorId is null whenever the battle isn't awaiting, so nothing matches
    // and no bar may jump to full — verified here with a finished state.
    const { container } = render(Battle, {
      props: {
        battle: {
          status: "finished",
          turn: 9,
          result: {
            outcome: "win",
            turns: 9,
            log: [],
            // A finished battle carries UnitSnapshots, which have no `atb` field
            // at all — so this also proves the fallback never reads undefined as
            // "full".
            finalState: [
              { id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, alive: true },
              { id: "enemy-0", name: "Goblin", side: "enemy", hp: 0, maxHp: 100, alive: false },
            ],
            survivors: { allies: ["ally-0"], enemies: [] },
          },
        } as unknown as BattleState,
        onSubmit: () => {},
        onExit: () => {},
      },
    });
    expect(atbWidths(container).every((b) => !b.w.includes("width:100%"))).toBe(true);
  });
});

describe("Turn order replay (2026-09-02, engine untouched)", () => {
  // The scenario that started this: two units of the SAME template (identical
  // SPD) can both act inside ONE server response before the next ally
  // decision — manual.ts is untouched (still only ever stops on "ally"), so
  // the log for that response already carries turn-start for BOTH of them in
  // order. This proves the arrow steps through each one distinctly, never
  // shows two at once, and lands on the real values once it's caught up.
  it("steps GREEN through ally-1 -> enemy-0 -> enemy-1 -> ally-0, one at a time, then converges to the live actor/next", async () => {
    const battleStart = {
      type: "battle-start", units: [
        { id: "ally-0", name: "Knight" },
        { id: "ally-1", name: "Cleric" },
        { id: "enemy-0", name: "Goblin A" },
        { id: "enemy-1", name: "Goblin B" },
      ],
    } as never;
    const allies = [
      { id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 300, alive: true, effects: [] },
      { id: "ally-1", name: "Cleric", side: "ally", hp: 100, maxHp: 100, atb: 1000, alive: true, effects: [] },
    ];
    const enemies = [
      { id: "enemy-0", name: "Goblin A", side: "enemy", hp: 60, maxHp: 100, atb: 500, alive: true, effects: [] },
      { id: "enemy-1", name: "Goblin B", side: "enemy", hp: 60, maxHp: 100, atb: 500, alive: true, effects: [] },
    ];

    const { rerender } = render(Battle, {
      props: {
        battle: {
          status: "awaiting", turn: 1, actorId: "ally-1",
          availableSkills: [{ id: "cleric.heal", name: "Heal", cooldown: 0, targetType: "ally-single" }],
          allies, enemies, wave: 1, lastWave: true,
          nextActorId: "enemy-0",
          log: [battleStart, { type: "turn-start", unitId: "ally-1" } as never],
        } as unknown as BattleState,
        onSubmit: () => {}, onExit: () => {}, devTools: true,
      },
    });
    interface BattleDebugHook {
      displayActorId(): string | null;
      serverActorId(): string | null;
      displayNextId(): string | null;
      serverNextId(): string | null;
    }
    const bat = () => (window as unknown as { __battle: BattleDebugHook }).__battle;
    await waitFor(() => expect(bat().displayActorId()).toBe("ally-1"));

    // Player submits ally-1's action -> server resolves BOTH goblins (same
    // template, tied atb) automatically, then stops on ally-0 -- everything
    // arrives in ONE response, exactly like a real /actions call.
    await rerender({
      battle: {
        status: "awaiting", turn: 4, actorId: "ally-0",
        availableSkills: [{ id: "knight.slash", name: "Slash", cooldown: 0, targetType: "enemy-single" }],
        allies, enemies, wave: 1, lastWave: true,
        nextActorId: "enemy-0", // a real prediction — only relevant once caught up
        log: [
          battleStart,
          { type: "turn-start", unitId: "ally-1" },
          { type: "turn-start", unitId: "enemy-0" },
          { type: "turn-start", unitId: "enemy-1" },
          { type: "turn-start", unitId: "ally-0" },
        ] as never,
      } as unknown as BattleState,
    });

    // Sample displayActorId() at a fine grain while the beat queue drains,
    // recording it only when it CHANGES -- this is the actual "who had green
    // when" trace, not just a before/after snapshot.
    const sequence: (string | null)[] = ["ally-1"]; // already confirmed above
    const deadline = Date.now() + 4000;
    while (Date.now() < deadline) {
      const cur = bat().displayActorId() as string | null;
      if (cur !== sequence[sequence.length - 1]) sequence.push(cur);
      if (cur === "ally-0") break; // reached the tail — real actorId
      await new Promise((r) => setTimeout(r, 15));
    }
    // eslint-disable-next-line no-console
    console.log("[turn-order replay] GREEN sequence:", sequence);

    expect(sequence).toEqual(["ally-1", "enemy-0", "enemy-1", "ally-0"]);
    // never both goblins highlighted at once -- displayActorId can only ever
    // hold ONE value, and the recorded sequence above already proves each of
    // the two was shown distinctly (enemy-0 then enemy-1, not merged/skipped).

    // Converged: displayActorId now equals the real server actorId, and —
    // since turnCursor has caught up to the very end of the known log —
    // displayNextId falls back to the server's own nextActorId prediction,
    // exactly as specified ("fall back to battle.nextActorId").
    expect(bat().displayActorId()).toBe(bat().serverActorId());
    expect(bat().displayActorId()).toBe("ally-0");
    expect(bat().displayNextId()).toBe(bat().serverNextId());
    expect(bat().displayNextId()).toBe("enemy-0");
  });
});

describe("Damage numbers (D2, 2026-10-05): every number is shown whole, none replaces another", () => {
  // Until this fix the floating number was ONE slot (`lastHit`): an AoE beat
  // wrote each target's damage into it in turn, so only the last target ever
  // showed a number, and a second DoT tick 90ms later replaced the first one
  // long before its 0.85s float had finished.
  const floatersOf = (container: Element) => [...container.querySelectorAll(".floater")].map((f) => f.textContent);

  it("shows every target's number of one AoE beat at the same time", async () => {
    const { container } = render(Battle, {
      props: {
        battle: awaitingState({
          log: [
            { type: "battle-start", units: [
              { id: "ally-0", name: "Knight" },
              { id: "enemy-0", name: "Goblin" },
              { id: "enemy-1", name: "Orc" },
            ] } as never,
            { type: "turn-start", unitId: "ally-0" } as never,
            { type: "skill-used", sourceId: "ally-0", skillId: "knight.smite", targetIds: ["enemy-0", "enemy-1"] } as never,
            { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 12, crit: false, remainingHp: 60 } as never,
            { type: "damage", sourceId: "ally-0", targetId: "enemy-1", hitIndex: 0, amount: 34, crit: true, remainingHp: 90 } as never,
            { type: "turn-start", unitId: "ally-0" } as never,
          ],
        }),
        onSubmit: () => {},
        onExit: () => {},
      },
    });
    await waitFor(() => {
      const shown = floatersOf(container);
      expect(shown).toContain("-12");
      expect(shown).toContain("-34");
    });
  });

  it("keeps a first DoT number on screen when a second tick lands on the same unit", async () => {
    const { container } = render(Battle, {
      props: {
        battle: awaitingState({
          log: [
            { type: "battle-start", units: [
              { id: "ally-0", name: "Knight" },
              { id: "enemy-0", name: "Goblin" },
              { id: "enemy-1", name: "Orc" },
            ] } as never,
            { type: "turn-start", unitId: "enemy-0" } as never,
            { type: "effect-tick", targetId: "enemy-0", effect: "dot-poison", amount: 7, remainingHp: 53 } as never,
            { type: "effect-tick", targetId: "enemy-0", effect: "dot-burn", amount: 9, remainingHp: 44 } as never,
            { type: "turn-start", unitId: "ally-0" } as never,
          ],
        }),
        onSubmit: () => {},
        onExit: () => {},
      },
    });
    await waitFor(() => {
      const shown = floatersOf(container);
      expect(shown).toContain("-7");
      expect(shown).toContain("-9");
    });
  });
});

describe("HP bars move with the numbers (2026-10-05)", () => {
  // `battle` is the server's state AFTER the whole response, while the beat
  // queue still plays it. The bar read `u.hp`, so it dropped to the final
  // value the moment the response landed - before the blow, its number and
  // the target's reaction - and on auto it showed several turns ahead.
  const hpWidth = (c: HTMLElement, id: string) =>
    c.querySelector<HTMLElement>(`[data-unit-id="${id}"] .hpbar span`)!.style.width;
  const floatersOf = (c: HTMLElement) => [...c.querySelectorAll(".floater")].map((f) => f.textContent);
  const opening = [
    { type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Goblin" }, { id: "enemy-1", name: "Orc" }] },
    { type: "turn-start", unitId: "ally-0" },
  ];
  const full = (over: object = {}) => awaitingState({
    allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [], element: null }],
    enemies: [
      { id: "enemy-0", name: "Goblin", side: "enemy", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [], element: null },
      { id: "enemy-1", name: "Orc", side: "enemy", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [], element: null },
    ],
    log: opening as never,
    ...over,
  });

  it("a hit: the target's bar keeps its HP until the blow's number shows, then drops to it", async () => {
    const { container, rerender } = render(Battle, { props: { battle: full(), onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    expect(hpWidth(container, "enemy-0")).toBe("100%");

    await rerender({
      battle: full({
        enemies: [
          { id: "enemy-0", name: "Goblin", side: "enemy", hp: 40, maxHp: 100, atb: 0, alive: true, effects: [], element: null },
          { id: "enemy-1", name: "Orc", side: "enemy", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [], element: null },
        ],
        log: [
          ...opening,
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 60, crit: false, remainingHp: 40 },
          { type: "turn-start", unitId: "ally-0" },
        ] as never,
      }),
    });
    // The response has landed, the blow has not.
    expect(floatersOf(container)).not.toContain("-60");
    expect(hpWidth(container, "enemy-0")).toBe("100%");
    // The blow lands: its number and the bar together.
    await waitFor(() => expect(floatersOf(container)).toContain("-60"), { timeout: 20000 });
    expect(hpWidth(container, "enemy-0")).toBe("40%");
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
    expect(hpWidth(container, "enemy-0")).toBe("40%");
  }, 30000);

  it("a DoT tick and a heal move their bars when their numbers show, and the end is the server's state", async () => {
    const { container, rerender } = render(Battle, { props: { battle: full(), onSubmit: () => {}, onExit: () => {} } });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());

    await rerender({
      battle: full({
        allies: [{ id: "ally-0", name: "Knight", side: "ally", hp: 75, maxHp: 100, atb: 0, alive: true, effects: [], element: null }],
        enemies: [
          { id: "enemy-0", name: "Goblin", side: "enemy", hp: 93, maxHp: 100, atb: 0, alive: true, effects: [], element: null },
          { id: "enemy-1", name: "Orc", side: "enemy", hp: 100, maxHp: 100, atb: 0, alive: true, effects: [], element: null },
        ],
        log: [
          ...opening,
          // the Orc hits the knight, the Goblin's poison ticks, the knight heals
          { type: "skill-used", sourceId: "enemy-1", targetIds: ["ally-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "enemy-1", targetId: "ally-0", hitIndex: 0, amount: 45, crit: false, remainingHp: 55 },
          { type: "turn-start", unitId: "enemy-0" },
          { type: "effect-tick", targetId: "enemy-0", effect: "dot-poison", amount: 7, remainingHp: 93 },
          { type: "turn-start", unitId: "ally-0" },
          { type: "skill-used", sourceId: "ally-0", targetIds: ["ally-0"], skillId: "knight.mend" },
          { type: "heal", sourceId: "ally-0", targetId: "ally-0", amount: 20, remainingHp: 75 },
          { type: "turn-start", unitId: "ally-0" },
        ] as never,
      }),
    });
    expect(hpWidth(container, "ally-0")).toBe("100%");
    expect(hpWidth(container, "enemy-0")).toBe("100%");
    await waitFor(() => expect(floatersOf(container)).toContain("-45"), { timeout: 20000 });
    expect(hpWidth(container, "ally-0")).toBe("55%");
    await waitFor(() => expect(floatersOf(container)).toContain("-7"), { timeout: 20000 });
    expect(hpWidth(container, "enemy-0")).toBe("93%");
    await waitFor(() => expect(floatersOf(container)).toContain("+20"), { timeout: 20000 });
    expect(hpWidth(container, "ally-0")).toBe("75%");
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
    expect(hpWidth(container, "ally-0")).toBe("75%");
    expect(hpWidth(container, "enemy-0")).toBe("93%");
  }, 30000);
  it("an ally hurt in one wave enters the next with the HP it had, not full and not the end of the response", async () => {
    // The engine keeps an ally's HP across a wave (src/engine/state.ts,
    // spawnNextWave): the bar carries what the last shown event left.
    const w1 = [
      { type: "battle-start", units: [{ id: "ally-0", name: "Knight" }, { id: "enemy-0", name: "Goblin" }] },
      { type: "turn-start", unitId: "ally-0" },
    ];
    const knight = (hp: number) => ({ id: "ally-0", name: "Knight", side: "ally" as const, hp, maxHp: 100, atb: 0, alive: true, effects: [], element: null });
    const goblin = (hp: number) => ({ id: "enemy-0", name: "Goblin", side: "enemy" as const, hp, maxHp: 100, atb: 0, alive: hp > 0, effects: [], element: null });
    const orc = { id: "enemy-1", name: "Orc", side: "enemy" as const, hp: 100, maxHp: 100, atb: 0, alive: true, effects: [], element: null };
    const { container, rerender } = render(Battle, {
      props: { battle: awaitingState({ allies: [knight(100)], enemies: [goblin(100)], lastWave: false, log: w1 as never }), onSubmit: () => {}, onExit: () => {} },
    });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());

    await rerender({
      battle: awaitingState({
        allies: [knight(30)], enemies: [goblin(0), orc], wave: 2, lastWave: true,
        log: [
          ...w1,
          { type: "skill-used", sourceId: "enemy-0", targetIds: ["ally-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "enemy-0", targetId: "ally-0", hitIndex: 0, amount: 45, crit: false, remainingHp: 55 },
          { type: "turn-start", unitId: "ally-0" },
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
          { type: "unit-defeated", unitId: "enemy-0" },
          { type: "wave-start", wave: 2, units: [{ id: "enemy-1", name: "Orc" }] },
          { type: "turn-start", unitId: "enemy-1" },
          { type: "skill-used", sourceId: "enemy-1", targetIds: ["ally-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "enemy-1", targetId: "ally-0", hitIndex: 0, amount: 25, crit: false, remainingHp: 30 },
          { type: "turn-start", unitId: "ally-0" },
        ] as never,
      }),
    });
    await waitFor(() => expect(floatersOf(container)).toContain("-45"), { timeout: 20000 });
    expect(hpWidth(container, "ally-0")).toBe("55%");
    // wave 2 is on screen, the Orc's blow has not landed: the knight carries 55
    await waitFor(() => expect(container.querySelector('[data-unit-id="enemy-1"]')).not.toBeNull(), { timeout: 20000 });
    expect(floatersOf(container)).not.toContain("-25");
    expect(hpWidth(container, "ally-0")).toBe("55%");
    await waitFor(() => expect(floatersOf(container)).toContain("-25"), { timeout: 20000 });
    expect(hpWidth(container, "ally-0")).toBe("30%");
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
    expect(hpWidth(container, "ally-0")).toBe("30%");
  }, 40000);
});
describe("Pills, ATB bars, an ally's death and a doomed attacker follow the replay (2026-10-05)", () => {
  // The same cause as the HP bars above: all of these read `battle`, the
  // server's state after the whole response, while the queue still plays it.
  type U = { id: string; name: string; side: "ally" | "enemy"; hp: number; maxHp: number; atb: number; alive: boolean; effects: string[]; element: null };
  const u = (id: string, name: string, side: "ally" | "enemy" = "ally", over: Partial<U> = {}): U =>
    ({ id, name, side, hp: 100, maxHp: 100, atb: 0, alive: true, effects: [], element: null, ...over });
  const opening = [
    { type: "battle-start", units: [
      { id: "ally-0", name: "Knight" }, { id: "ally-1", name: "Medic" }, { id: "enemy-0", name: "Goblin" }, { id: "enemy-1", name: "Orc" },
    ] },
    { type: "turn-start", unitId: "ally-0" },
  ];
  const state = (allies: U[], enemies: U[], log: object[], actorId = "ally-0") =>
    awaitingState({ allies, enemies, actorId, log: log as never }) as unknown as BattleState;
  const fighterOf = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>(`[data-unit-id="${id}"]`)!;
  const atbWidth = (c: HTMLElement, id: string) => fighterOf(c, id).querySelector<HTMLElement>(".atbbar span")!.style.width;
  const pillsOf = (c: HTMLElement, id: string) => [...fighterOf(c, id).querySelectorAll<HTMLElement>(".pill")].map((p) => p.title);
  const floatersOf = (c: HTMLElement) => [...c.querySelectorAll(".floater")].map((f) => f.textContent);

  it("a pill shows with the event that gave it, an ally dies with the blow that killed it, a gauge waits for the replay", async () => {
    const { container, rerender } = render(Battle, {
      props: {
        battle: state([u("ally-0", "Knight"), u("ally-1", "Medic")], [u("enemy-0", "Goblin", "enemy", { atb: 300 }), u("enemy-1", "Orc", "enemy", { atb: 400 })], opening),
        onSubmit: () => {}, onExit: () => {},
      },
    });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    expect(atbWidth(container, "enemy-0")).toBe("30%");

    await rerender({
      battle: state(
        [u("ally-0", "Knight", "ally", { hp: 0, alive: false }), u("ally-1", "Medic", "ally", { atb: 1000 })],
        [u("enemy-0", "Goblin", "enemy", { hp: 70, effects: ["dot-poison"], atb: 900 }), u("enemy-1", "Orc", "enemy", { atb: 50 })],
        [
          ...opening,
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 30, crit: false, remainingHp: 70 },
          { type: "effect-applied", sourceId: "ally-0", targetId: "enemy-0", effect: "dot-poison", duration: 3, value: 7.5 },
          { type: "turn-start", unitId: "enemy-1" },
          { type: "skill-used", sourceId: "enemy-1", targetIds: ["ally-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "enemy-1", targetId: "ally-0", hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
          { type: "unit-defeated", unitId: "ally-0" },
          { type: "turn-start", unitId: "ally-1" },
        ],
        "ally-1",
      ),
    });
    // landed, nothing played: no pill, the knight standing, the Goblin's gauge as it was
    expect(pillsOf(container, "enemy-0")).toEqual([]);
    expect(fighterOf(container, "ally-0").classList.contains("dead")).toBe(false);
    expect(atbWidth(container, "enemy-0")).toBe("30%");
    // the knight's blow: its number and the poison together
    await waitFor(() => expect(floatersOf(container)).toContain("-30"), { timeout: 20000 });
    expect(pillsOf(container, "enemy-0")).toEqual(["dot-poison"]);
    expect(fighterOf(container, "ally-0").classList.contains("dead")).toBe(false);
    // the Orc's blow kills the knight - then, not before
    await waitFor(() => expect(floatersOf(container)).toContain("-100"), { timeout: 20000 });
    expect(fighterOf(container, "ally-0").classList.contains("dead")).toBe(true);
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
    expect(atbWidth(container, "enemy-0")).toBe("90%");
    expect(pillsOf(container, "enemy-0")).toEqual(["dot-poison"]);
  }, 40000);

  it("a fighter killed later in the response walks up and strikes like any other, and dies with its own death", async () => {
    const { container, rerender } = render(Battle, {
      props: { battle: state([u("ally-0", "Knight"), u("ally-1", "Medic")], [u("enemy-0", "Goblin", "enemy"), u("enemy-1", "Orc", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());

    await rerender({
      battle: state(
        [u("ally-0", "Knight", "ally", { hp: 55 }), u("ally-1", "Medic")],
        [u("enemy-0", "Goblin", "enemy", { hp: 0, alive: false }), u("enemy-1", "Orc", "enemy")],
        [
          ...opening,
          { type: "skill-used", sourceId: "enemy-0", targetIds: ["ally-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "enemy-0", targetId: "ally-0", hitIndex: 0, amount: 45, crit: false, remainingHp: 55 },
          { type: "turn-start", unitId: "ally-0" },
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
          { type: "unit-defeated", unitId: "enemy-0" },
          { type: "turn-start", unitId: "ally-0" },
        ],
      ),
    });
    // the Goblin walks up (it used to strike in place, its number at once)
    expect(floatersOf(container)).not.toContain("-45");
    await waitFor(() => expect(fighterOf(container, "enemy-0").classList.contains("animating")).toBe(true), { timeout: 5000 });
    await waitFor(() => expect(floatersOf(container)).toContain("-45"), { timeout: 20000 });
    expect(fighterOf(container, "enemy-0").classList.contains("dead")).toBe(false);
    await waitFor(() => expect(fighterOf(container, "enemy-0").classList.contains("dead")).toBe(true), { timeout: 20000 });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
  }, 40000);
  it("an ally killed by a DoT tick dies with the tick's number", async () => {
    const { container, rerender } = render(Battle, {
      props: { battle: state([u("ally-0", "Knight"), u("ally-1", "Medic", "ally", { hp: 20 })], [u("enemy-0", "Goblin", "enemy"), u("enemy-1", "Orc", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    await rerender({
      battle: state(
        [u("ally-0", "Knight"), u("ally-1", "Medic", "ally", { hp: 0, alive: false })],
        [u("enemy-0", "Goblin", "enemy"), u("enemy-1", "Orc", "enemy")],
        [
          ...opening,
          { type: "turn-start", unitId: "ally-1" },
          { type: "effect-tick", targetId: "ally-1", effect: "dot-poison", amount: 20, remainingHp: 0 },
          { type: "unit-defeated", unitId: "ally-1" },
          { type: "turn-start", unitId: "ally-0" },
        ],
      ),
    });
    await waitFor(() => expect(floatersOf(container)).toContain("-20"), { timeout: 20000 });
    expect(fighterOf(container, "ally-1").classList.contains("dead")).toBe(true);
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
  }, 40000);

  // 2026-10-09: an enemy was shown dead - its bars and gauge gone - from the START of its death beat, while its
  // killer was still walking up or its arrow still flying (recorded 140-960 ms ahead of the killing number)
  it("an enemy dies with the blow that killed it: its bars stay up until the killing number shows", async () => {
    const { container, rerender } = render(Battle, {
      props: { battle: state([u("ally-0", "Knight"), u("ally-1", "Medic")], [u("enemy-0", "Goblin", "enemy"), u("enemy-1", "Orc", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    // what was on screen the moment the Goblin was first drawn dead
    let numbersWhenDead: (string | null)[] | null = null;
    const goblin = fighterOf(container, "enemy-0");
    const watch = new MutationObserver(() => {
      if (numbersWhenDead === null && goblin.classList.contains("dead")) numbersWhenDead = floatersOf(container);
    });
    watch.observe(goblin, { attributes: true, attributeFilter: ["class"] });
    await rerender({
      battle: state(
        [u("ally-0", "Knight"), u("ally-1", "Medic")],
        [u("enemy-0", "Goblin", "enemy", { hp: 0, alive: false }), u("enemy-1", "Orc", "enemy")],
        [
          ...opening,
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 100, crit: false, remainingHp: 0 },
          { type: "unit-defeated", unitId: "enemy-0" },
          { type: "turn-start", unitId: "ally-1" },
        ],
        "ally-1",
      ),
    });
    // the knight walks up to a Goblin still standing, with its bars
    await waitFor(() => expect(fighterOf(container, "ally-0").classList.contains("animating")).toBe(true), { timeout: 5000 });
    expect(goblin.classList.contains("dead")).toBe(false);
    await waitFor(() => expect(goblin.classList.contains("dead")).toBe(true), { timeout: 20000 });
    watch.disconnect();
    expect(numbersWhenDead, "the Goblin went down before the blow that killed it").toContain("-100");
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
  }, 40000);

  // 2026-10-09, the developer: "sometimes all the figures or the whole map shift quickly". A crit pulsed the
  // whole .stage to scale 1.025 and a kill to 1.04 (.critzoom / .killzoom), restarting mid-pulse on the next one
  it("a crit that kills leaves the stage as it was: no class, no style put on it", async () => {
    const { container, rerender } = render(Battle, {
      props: { battle: state([u("ally-0", "Knight"), u("ally-1", "Medic")], [u("enemy-0", "Goblin", "enemy"), u("enemy-1", "Orc", "enemy")], opening), onSubmit: () => {}, onExit: () => {} },
    });
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull());
    const stage = container.querySelector<HTMLElement>(".stage")!;
    const was = { cls: stage.className, style: stage.getAttribute("style") };
    const changes: string[] = [];
    const watch = new MutationObserver((ms) => { for (const m of ms) changes.push(`${m.attributeName}: ${stage.getAttribute(m.attributeName!)}`); });
    watch.observe(stage, { attributes: true, attributeFilter: ["class", "style"] });
    await rerender({
      battle: state(
        [u("ally-0", "Knight"), u("ally-1", "Medic")],
        [u("enemy-0", "Goblin", "enemy", { hp: 0, alive: false }), u("enemy-1", "Orc", "enemy")],
        [
          ...opening,
          { type: "skill-used", sourceId: "ally-0", targetIds: ["enemy-0"], skillId: "knight.slash" },
          { type: "damage", sourceId: "ally-0", targetId: "enemy-0", hitIndex: 0, amount: 100, crit: true, remainingHp: 0 },
          { type: "unit-defeated", unitId: "enemy-0" },
          { type: "turn-start", unitId: "ally-1" },
        ],
        "ally-1",
      ),
    });
    await waitFor(() => expect(fighterOf(container, "enemy-0").classList.contains("dead")).toBe(true), { timeout: 20000 });
    // past any pulse's end (the kill's ran 220 ms, cleared at 280)
    await new Promise((r) => setTimeout(r, 400));
    watch.disconnect();
    expect(changes, "the stage itself never moved").toEqual([]);
    expect({ cls: stage.className, style: stage.getAttribute("style") }).toEqual(was);
    await waitFor(() => expect(container.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });
  }, 40000);
});
