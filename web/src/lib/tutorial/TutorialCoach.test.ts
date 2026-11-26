/**
 * TutorialCoach: the three kinds of step on screen, and the lock.
 *
 * The lock is the part that can hurt a player, so it is tested both ways: with
 * a target on screen everything but the target is covered and a press on the
 * cover reaches nothing (not even Phaser's window listener); with no target on
 * screen nothing is covered at all.
 */

import { render, screen, fireEvent } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import TutorialCoach from "./TutorialCoach.svelte";
import { clearTargets, registerTarget } from "./targets";
import type { TutorialStep } from "../../../../src/game/types";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { HOVER_MS, LOOK_MS } from "./look";

afterEach(() => clearTargets());

const pointStep: TutorialStep = {
  id: "first-summon",
  kind: "point",
  title: "Summon your heroes",
  body: "Open your scrolls.",
  requires: "has-heroes",
  targets: [
    { id: "village-summon", text: "Tap the Summon Platform." },
    { id: "summon-x10", text: "Tap SUMMON x10." },
  ],
};

function registerVisible(id: string) {
  const target = document.createElement("button");
  document.body.appendChild(target);
  const off = registerTarget(id, () => ({
    rect: { left: 100, top: 200, width: 80, height: 40 },
    hits: (e) => e === target,
    ready: true,
  }));
  return { target, off };
}

describe("TutorialCoach — point step", () => {
  it("dims around the visible target and says that target's line", () => {
    const { target } = registerVisible("summon-x10");
    const { container } = render(TutorialCoach, {
      props: { step: pointStep, inVillage: false, onAdvance: () => {}, elementAt: () => target },
    });
    expect(container.querySelectorAll(".blk").length).toBe(4);
    expect(container.querySelector(".coach")?.getAttribute("data-target")).toBe("summon-x10");
    expect(screen.getByText(/Tap SUMMON x10\./)).toBeTruthy();
  });

  it("a press on the dim reaches neither a click handler nor the window (Phaser)", async () => {
    const { target } = registerVisible("summon-x10");
    const { container } = render(TutorialCoach, {
      props: { step: pointStep, inVillage: false, onAdvance: () => {}, elementAt: () => target },
    });
    let reachedWindow = 0;
    const count = () => reachedWindow++;
    window.addEventListener("mousedown", count);
    window.addEventListener("mouseup", count);
    try {
      const blk = container.querySelector(".blk")!;
      await fireEvent.mouseDown(blk);
      await fireEvent.mouseUp(blk);
      expect(reachedWindow).toBe(0);
    } finally {
      window.removeEventListener("mousedown", count);
      window.removeEventListener("mouseup", count);
    }
  });

  // A pointer the player cannot see must never be a lock they cannot leave.
  it("covers nothing when no target is on screen, and falls back to the step text", () => {
    const { container } = render(TutorialCoach, {
      props: { step: pointStep, inVillage: true, onAdvance: () => {}, elementAt: () => null },
    });
    expect(container.querySelectorAll(".blk").length).toBe(0);
    expect(screen.getByText(/Open your scrolls\./)).toBeTruthy();
  });

  it("draws a speaker's caption as a conversation bar", () => {
    const { target } = registerVisible("summon-x10");
    render(TutorialCoach, {
      props: {
        step: { ...pointStep, speaker: "Aria", sprite: "Cleric" },
        inVillage: false, onAdvance: () => {}, elementAt: () => target,
      },
    });
    expect(screen.getByText("Aria")).toBeTruthy();
    expect(screen.getByText("Tap SUMMON x10.")).toBeTruthy();
  });
});

describe("TutorialCoach — dialogue and info steps", () => {
  const info: TutorialStep = { id: "your-team", kind: "info", title: "Your heroes", body: "Four fight at a time." };
  const dialogue: TutorialStep = {
    id: "intro", kind: "dialogue", title: "Welcome", body: "",
    lines: [{ speaker: "Aria", text: "Welcome, summoner." }],
  };

  it("an info card advances on Continue", async () => {
    let advanced = 0;
    render(TutorialCoach, { props: { step: info, inVillage: true, onAdvance: () => advanced++ } });
    expect(screen.getByText("Four fight at a time.")).toBeTruthy();
    await fireEvent.click(screen.getByText("Continue"));
    expect(advanced).toBe(1);
  });

  it("a dialogue cannot be skipped: no Skip, Escape does nothing, every line is tapped", async () => {
    let advanced = 0;
    const { container } = render(TutorialCoach, {
      props: { step: dialogue, inVillage: true, onAdvance: () => advanced++ },
    });
    expect(screen.getByText("Aria")).toBeTruthy();
    expect(screen.queryByText(/Skip/)).toBeNull();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(advanced).toBe(0);
    const dlg = container.querySelector(".dlg")!;
    await fireEvent.click(dlg); // completes the line
    await fireEvent.click(dlg); // last line -> done
    expect(advanced).toBe(1);
  });

  it("a battle step shows in a battle and not in the village", () => {
    const inFight: TutorialStep = { ...dialogue, at: "battle" };
    const first = render(TutorialCoach, {
      props: { step: inFight, inVillage: true, inBattle: false, onAdvance: () => {} },
    });
    expect(screen.queryByText("Aria")).toBeNull();
    first.unmount();
    render(TutorialCoach, {
      props: { step: inFight, inVillage: false, inBattle: true, onAdvance: () => {} },
    });
    expect(screen.getByText("Aria")).toBeTruthy();
  });

  it("a village step waits, unseen, while a battle is on", () => {
    const { container } = render(TutorialCoach, {
      props: { step: info, inVillage: false, inBattle: true, onAdvance: () => {} },
    });
    expect(container.textContent?.trim()).toBe("");
  });

  // Never open a conversation over a half-finished screen: point the way out.
  it("outside the village it points at the open screen's way out instead", () => {
    const { target } = registerVisible("screen-close");
    const { container } = render(TutorialCoach, {
      props: { step: info, inVillage: false, onAdvance: () => {}, elementAt: () => target },
    });
    expect(screen.queryByText("Continue")).toBeNull();
    expect(container.querySelector(".coach")?.getAttribute("data-target")).toBe("screen-close");
    expect(screen.getByText(/Head back to the village/)).toBeTruthy();
  });

  // The way back is said in the narrator's bar like every other step, never as
  // a card of its own with the step's title over it (the developer, 2026-10-03).
  it("says the way back in the knight's bar, with no card and no step title", () => {
    const { target } = registerVisible("screen-close");
    const titled: TutorialStep = { ...info, title: "Good luck" };
    const { container } = render(TutorialCoach, {
      props: { step: titled, inVillage: false, onAdvance: () => {}, elementAt: () => target },
    });
    expect(container.querySelector(".coach .bar .speaker")?.textContent).toBe("Knight");
    expect(container.querySelector(".coach .bar img")?.getAttribute("src")).toBe("/ui/portraits/knight.webp?v=2");
    expect(container.querySelector(".coach .bar p")?.textContent).toBe("Head back to the village to continue.");
    expect(container.textContent).not.toContain("Good luck");
  });
});

// The "Tutorial · n/34" badge is gone from every way a step is drawn.
describe("TutorialCoach — no step counter", () => {
  it("a pointer step's bar carries no counter", () => {
    const { target } = registerVisible("summon-x10");
    const { container } = render(TutorialCoach, {
      props: { step: { ...pointStep, speaker: "Aria" }, inVillage: true, onAdvance: () => {}, elementAt: () => target },
    });
    expect(container.querySelector(".coach .bar")).toBeTruthy();
    expect(container.textContent).not.toMatch(/Tutorial|\d+\s*\/\s*\d+/);
  });
});

// The script greets the player by name; the config carries `{name}` because the
// server's step config is one text for every account.
describe("TutorialCoach — the player's own name", () => {
  it("puts the account's name into a dialogue line", async () => {
    const { container } = render(TutorialCoach, {
      props: {
        step: { id: "intro", kind: "dialogue", title: "Welcome", body: "",
          lines: [{ speaker: "Aria", text: "Welcome, {name}! I'm glad you're here." }] },
        inVillage: true, playerName: "Brambor", onAdvance: () => {},
      },
    });
    // The line types itself out; one tap finishes it.
    await fireEvent.click(container.querySelector(".dlg")!);
    expect(container.textContent).toContain("Welcome, Brambor!");
    expect(container.textContent).not.toContain("{name}");
  });

  it("puts it into a pointer's caption too", () => {
    const { target } = registerVisible("summon-x10");
    const { container } = render(TutorialCoach, {
      props: {
        step: { ...pointStep, targets: [{ id: "summon-x10", text: "Off you go, {name}." }] },
        inVillage: false, playerName: "Brambor", onAdvance: () => {}, elementAt: () => target,
      },
    });
    expect(container.textContent).toContain("Off you go, Brambor.");
  });
});

// Two steps draw their hint ON the thing they talk about instead of dimming the
// screen around it: the bars explanation and "pick any enemy". Both still carry
// their targets, which is what notices the press that completes them.
describe("TutorialCoach — a marked step", () => {
  const marked: TutorialStep = {
    id: "battle-target", kind: "point", title: "t", body: "b",
    mark: "enemies",
    targets: [{ id: "battle-enemy", text: "Pick any enemy." }],
  };

  it("covers nothing, even with its target right there, and still says its line", () => {
    const { target } = registerVisible("battle-enemy");
    const { container } = render(TutorialCoach, {
      props: { step: marked, inVillage: false, inBattle: true, onAdvance: () => {}, elementAt: () => target },
    });
    expect(container.querySelectorAll(".blk").length, "a marked step must not dim").toBe(0);
    expect(container.querySelectorAll(".ring").length, "nor draw a ring").toBe(0);
    expect(container.textContent).toContain("Pick any enemy.");
  });

  it("still ends on a press inside its target", async () => {
    const { target } = registerVisible("battle-enemy"); // at 100,200 80x40
    let advanced = 0;
    render(TutorialCoach, {
      props: { step: marked, inVillage: false, inBattle: true, onAdvance: () => advanced++, elementAt: () => target },
    });
    await fireEvent.pointerDown(window, { clientX: 140, clientY: 220 });
    await fireEvent.pointerUp(window, { clientX: 140, clientY: 220 });
    expect(advanced).toBe(1);
  });

  // "Any enemy you like": every living enemy registers as battle-enemy, and the
  // coach's `found` is only the first of them. A press on another one used to
  // go unnoticed, so the step stood through the whole fight.
  it("ends on a press on ANY enemy, not only the first one registered", async () => {
    const first = registerVisible("battle-enemy"); // at 100,200 80x40
    const second = document.createElement("button");
    document.body.appendChild(second);
    registerTarget("battle-enemy", () => ({
      rect: { left: 600, top: 200, width: 80, height: 40 },
      hits: (e) => e === second,
      ready: true,
    }));
    let advanced = 0;
    render(TutorialCoach, {
      props: {
        step: marked, inVillage: false, inBattle: true, onAdvance: () => advanced++,
        elementAt: (x) => (x >= 600 ? second : first.target),
      },
    });
    await fireEvent.pointerDown(window, { clientX: 640, clientY: 220 });
    await fireEvent.pointerUp(window, { clientX: 640, clientY: 220 });
    expect(advanced).toBe(1);
    // and a press on empty floor between them still does nothing
    await fireEvent.pointerDown(window, { clientX: 400, clientY: 220 });
    await fireEvent.pointerUp(window, { clientX: 400, clientY: 220 });
    expect(advanced).toBe(1);
  });
});

// A `quiet` step waits on something playing out — the summon reveal arriving,
// the last enemy falling — so it must not narrate the wait.
describe("TutorialCoach — a quiet step", () => {
  const quiet: TutorialStep = {
    id: "claim-loot", kind: "point", title: "Your loot", body: "Open the chest.",
    quiet: true,
    targets: [{ id: "chest-open", text: "Select the chest to claim your loot." }],
  };

  it("says nothing at all while its target is not on screen", () => {
    const { container } = render(TutorialCoach, {
      props: { step: quiet, inVillage: false, inBattle: true, onAdvance: () => {}, elementAt: () => null },
    });
    expect(container.textContent?.trim(), "a quiet step must not fall back to `body`").toBe("");
  });

  it("speaks the moment the target appears", () => {
    const { target } = registerVisible("chest-open");
    const { container } = render(TutorialCoach, {
      props: { step: quiet, inVillage: false, inBattle: true, onAdvance: () => {}, elementAt: () => target },
    });
    expect(container.textContent).toContain("Select the chest to claim your loot.");
  });
});

describe("TutorialCoach — a pointer step ends on a press of its last target", () => {
  const tapEnemy: TutorialStep = {
    id: "battle-target", kind: "point", title: "t", body: "b",
    targets: [{ id: "battle-enemy", text: "Tap an enemy." }],
  };
  const press = async (x: number, y: number) => {
    await fireEvent.pointerDown(window, { clientX: x, clientY: y });
    await fireEvent.pointerUp(window, { clientX: x, clientY: y });
  };

  it("a press inside the target advances; one on the dim does not", async () => {
    const { target } = registerVisible("battle-enemy"); // at 100,200 80x40
    let advanced = 0;
    render(TutorialCoach, {
      props: { step: tapEnemy, inVillage: false, inBattle: true, onAdvance: () => advanced++, elementAt: () => target },
    });
    await press(10, 10);
    expect(advanced).toBe(0);
    await press(140, 220);
    expect(advanced).toBe(1);
  });

  // The reward screen's count takes the first press for itself: it cancels the
  // pointerdown and eats the click, so Continue is never pressed. The coach
  // used to count that press anyway, and the server moved the tutorial on
  // while the player was still on the victory screen (found live, step 27).
  it("a press another listener swallowed (its pointerdown cancelled) does not advance", async () => {
    const { target } = registerVisible("battle-enemy"); // at 100,200 80x40
    let advanced = 0;
    render(TutorialCoach, {
      props: { step: tapEnemy, inVillage: false, inBattle: true, onAdvance: () => advanced++, elementAt: () => target },
    });
    // registered after the coach, as a screen opened during the step is
    const swallow = (e: Event) => e.preventDefault();
    window.addEventListener("pointerdown", swallow, true);
    try {
      await press(140, 220);
      expect(advanced, "a swallowed press completed the step").toBe(0);
    } finally {
      window.removeEventListener("pointerdown", swallow, true);
    }
    await press(140, 220);
    expect(advanced).toBe(1);
  });

  // A step with `requires` asks on a press too - the server is what decides,
  // and it refuses until its fact holds (tests/game/tutorial.test.ts). Without
  // this ask, a step whose fact the account already satisfies would sit on its
  // own pointer until something else happened to move the account.
  it("a step with `requires` asks on a press as well", async () => {
    const { target } = registerVisible("summon-x10");
    let advanced = 0;
    render(TutorialCoach, {
      props: { step: pointStep, inVillage: false, onAdvance: () => advanced++, elementAt: () => target },
    });
    await press(140, 220);
    expect(advanced).toBe(1);
  });
});

// Found live on 2026-10-04: the press on the Shop button counted, the advance
// POST answered in 10 ms - and for 2-8 s the coach, inside the open Shop, went
// on pointing at the Shop's home button with "Head back to the village first.",
// because opening the Shop held the page's thread and the next step had not
// arrived yet. 4 of 6 walkers obeyed it and stalled in the village.
describe("TutorialCoach — a finished step while the next one is on its way", () => {
  const openShop = DEFAULT_CONFIG.tutorial.steps.find((s) => s.id === "open-shop")!;
  const takeScrolls = DEFAULT_CONFIG.tutorial.steps.find((s) => s.id === "take-scrolls")!;
  const press = async (x: number, y: number) => {
    await fireEvent.pointerDown(window, { clientX: x, clientY: y });
    await fireEvent.pointerUp(window, { clientX: x, clientY: y });
  };
  const nextFrames = () => new Promise((r) => setTimeout(r, 60));

  /** The village's Shop button, and the Shop's home button + FREE card under it. */
  function village() {
    const el = (id: string) => { const e = document.createElement("button"); e.dataset.id = id; document.body.appendChild(e); return e; };
    const navShop = el("nav-shop"), home = el("screen-close"), card = el("shop-free-scrolls"), cover = el("cover");
    const rects = {
      "nav-shop": { left: 100, top: 200, width: 80, height: 40 },
      "screen-close": { left: 500, top: 50, width: 60, height: 60 },
      "shop-free-scrolls": { left: 300, top: 400, width: 120, height: 160 },
    };
    const world = { shopOpen: false };
    const onTop = (e: HTMLElement) => (e === navShop ? !world.shopOpen : world.shopOpen);
    for (const [id, e] of [["nav-shop", navShop], ["screen-close", home], ["shop-free-scrolls", card]] as const) {
      registerTarget(id, () => ({ rect: rects[id], hits: (hit) => hit === e, ready: true }));
    }
    // What lies at a point: a target that is on top there, else whatever covers it.
    const elementAt = (x: number, y: number) => {
      for (const [id, e] of [["nav-shop", navShop], ["screen-close", home], ["shop-free-scrolls", card]] as const) {
        const r = rects[id];
        if (onTop(e) && x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height) return e;
      }
      return cover;
    };
    return { world, elementAt };
  }

  it("the steps are the ones this test is about", () => {
    expect(openShop.targets?.map((t) => t.id)).toEqual(["screen-close", "nav-shop"]);
    expect(takeScrolls.requires).toBeUndefined();
  });

  it("once the Shop button is pressed, the coach does not send the player back out of the Shop", async () => {
    const { world, elementAt } = village();
    let advanced = 0;
    const { container, rerender } = render(TutorialCoach, {
      props: { step: openShop, inVillage: true, onAdvance: () => { advanced++; return new Promise(() => {}); }, elementAt },
    });
    expect(container.querySelector(".coach")?.getAttribute("data-target")).toBe("nav-shop");
    await press(140, 220);
    expect(advanced).toBe(1);
    world.shopOpen = true; // the Shop opens before the next step has arrived
    await nextFrames();
    expect(screen.queryByText("Head back to the village first."), "pointed back out of the Shop").toBeNull();
    expect(container.querySelector(".coach")).toBeNull();
    await rerender({ step: takeScrolls, inVillage: false });
    await nextFrames();
    expect(container.querySelector(".coach")?.getAttribute("data-target")).toBe("shop-free-scrolls");
  });

  it("an ask that fails shows the step again, so the player is never left with nothing", async () => {
    const { elementAt } = village();
    let fail!: () => void;
    const { container } = render(TutorialCoach, {
      props: { step: openShop, inVillage: true, onAdvance: () => new Promise<void>((_, no) => { fail = () => no(new Error("offline")); }), elementAt },
    });
    await press(140, 220);
    await nextFrames();
    expect(container.querySelector(".coach")).toBeNull();
    fail();
    await nextFrames();
    expect(container.querySelector(".coach")?.getAttribute("data-target")).toBe("nav-shop");
  });

  // Only asking: the server refuses until its fact holds, and the pointer is
  // what the player still has to follow.
  it("a step with `requires` keeps its pointer while it asks", async () => {
    const { target } = registerVisible("summon-x10");
    const { container } = render(TutorialCoach, {
      props: { step: pointStep, inVillage: false, onAdvance: () => new Promise(() => {}), elementAt: () => target },
    });
    await press(140, 220);
    await nextFrames();
    expect(container.querySelector(".coach")?.getAttribute("data-target")).toBe("summon-x10");
  });

  it("take-scrolls in the village leads back into the Shop", async () => {
    const { elementAt } = village();
    const { container } = render(TutorialCoach, {
      props: { step: takeScrolls, inVillage: true, onAdvance: () => {}, elementAt },
    });
    expect(container.querySelector(".coach")?.getAttribute("data-target")).toBe("nav-shop");
    expect(screen.getByText("Every journey starts with supplies. Open the Shop.")).toBeTruthy();
  });
});

// A reload puts the player in the village. A step that only exists to get them
// OUT of a screen then waited for a press on that screen's way out, with no
// screen open - "Return to the village." and no ring, for good (walked
// 2026-10-04: leave-shop, leave-summon). `summon-ok` waited, quiet, for the OK
// of a summon result the reload had thrown away: nothing on screen at all.
describe("TutorialCoach — a step that ends in the village", () => {
  const steps = ["leave-shop", "leave-summon", "leave-heroes", "summon-ok"].map(
    (id) => DEFAULT_CONFIG.tutorial.steps.find((s) => s.id === id)!,
  );
  const nextFrames = () => new Promise((r) => setTimeout(r, 60));

  for (const step of steps) {
    it(`${step.id} ends by itself once the player is in the village`, async () => {
      let advanced = 0;
      const { container } = render(TutorialCoach, {
        props: { step, inVillage: true, onAdvance: () => { advanced++; return new Promise(() => {}); }, elementAt: () => null },
      });
      await nextFrames();
      expect(advanced, `${step.id} did not end in the village`).toBe(1);
      expect(container.querySelector(".coach"), "it went on talking about a screen that is not there").toBeNull();
    });
  }

  it("inside the screen it still points at the way out, and ends on arriving in the village", async () => {
    const { target } = registerVisible("screen-close");
    let advanced = 0;
    const { container, rerender } = render(TutorialCoach, {
      props: { step: steps[0]!, inVillage: false, onAdvance: () => { advanced++; }, elementAt: () => target },
    });
    await nextFrames();
    expect(advanced).toBe(0);
    expect(container.querySelector(".coach")?.getAttribute("data-target")).toBe("screen-close");
    await rerender({ inVillage: true });
    await nextFrames();
    expect(advanced).toBe(1);
  });

  // One ask per arrival in the village: an ask that fails (offline) must not
  // turn into a request loop. The step shows again and the next arrival asks.
  it("a failed ask is not repeated until the player comes back to the village", async () => {
    let asks = 0;
    const { rerender } = render(TutorialCoach, {
      props: { step: steps[0]!, inVillage: true, onAdvance: () => { asks++; return Promise.reject(new Error("offline")); }, elementAt: () => null },
    });
    await nextFrames();
    // App re-fetches the account every few seconds: the same step, a new object
    await rerender({ step: { ...steps[0]! } });
    await nextFrames();
    await rerender({ step: { ...steps[0]! } });
    await nextFrames();
    expect(asks, "a failed ask was retried on every account refresh").toBe(1);
    await rerender({ inVillage: false });
    await rerender({ inVillage: true });
    await nextFrames();
    expect(asks).toBe(2);
  });

  it("a step without the flag waits in the village as before", async () => {
    let advanced = 0;
    render(TutorialCoach, {
      props: { step: { ...steps[0]!, endsInVillage: undefined }, inVillage: true, onAdvance: () => { advanced++; }, elementAt: () => null },
    });
    await nextFrames();
    expect(advanced).toBe(0);
  });
});

// A reload mid-fight (walked 2026-10-04): the battle's dialogue steps showed
// nothing at all in the village, its pointer steps a caption with no ring, and
// none of them could end. Whether the battle was won is the server's to say.
describe("TutorialCoach — a battle step outside the battle", () => {
  const battleSteps = DEFAULT_CONFIG.tutorial.steps.filter((s) => s.battle);
  const nextFrames = () => new Promise((r) => setTimeout(r, 60));

  for (const step of battleSteps) {
    it(`${step.id} in the village asks the server where to go, and says nothing meanwhile`, async () => {
      let lost = 0, advanced = 0;
      const { container } = render(TutorialCoach, {
        props: {
          step, inVillage: true, inBattle: false, elementAt: () => null,
          onAdvance: () => { advanced++; }, onBattleLost: () => { lost++; return new Promise(() => {}); },
        },
      });
      await nextFrames();
      expect(lost, `${step.id} did not ask`).toBe(1);
      expect(advanced, "a battle step must not simply end: the server decides").toBe(0);
      expect(container.querySelector(".coach")).toBeNull();
      expect(container.querySelector(".dlg")).toBeNull();
    });
  }

  it("inside the battle it asks nothing", async () => {
    let lost = 0;
    render(TutorialCoach, {
      props: { step: battleSteps[1]!, inVillage: false, inBattle: true, elementAt: () => null, onAdvance: () => {}, onBattleLost: () => { lost++; } },
    });
    await nextFrames();
    expect(lost).toBe(0);
  });
});

// Found 2026-10-04: a press 5 px beside "Heroes" - inside the hole's margin,
// outside the button - completed the step while nothing opened. A press
// counts only on the target itself, and the blockers leave only it open.
describe("TutorialCoach — only a press on the target itself counts", () => {
  const tapEnemy: TutorialStep = {
    id: "battle-target", kind: "point", title: "t", body: "b",
    targets: [{ id: "battle-enemy", text: "Tap an enemy." }],
  };
  const press = async (x: number, y: number) => {
    await fireEvent.pointerDown(window, { clientX: x, clientY: y });
    await fireEvent.pointerUp(window, { clientX: x, clientY: y });
  };

  it("not in the margin the hole draws around it", async () => {
    const { target } = registerVisible("battle-enemy"); // at 100,200 80x40
    let advanced = 0;
    render(TutorialCoach, {
      props: { step: tapEnemy, inVillage: false, inBattle: true, onAdvance: () => advanced++, elementAt: () => target },
    });
    await press(185, 220); // 5 px right of it
    await press(140, 196); // 4 px above it
    expect(advanced).toBe(0);
    await press(140, 220);
    expect(advanced).toBe(1);
  });

  it("not inside its rect when something else is what is there", async () => {
    const { target } = registerVisible("battle-enemy");
    const neighbour = document.createElement("div");
    document.body.appendChild(neighbour);
    let advanced = 0;
    // the target's centre is the target; the press point is the neighbour's
    const elementAt = (x: number) => (x === 140 ? target : neighbour);
    render(TutorialCoach, {
      props: { step: tapEnemy, inVillage: false, inBattle: true, onAdvance: () => advanced++, elementAt },
    });
    await press(105, 205);
    expect(advanced).toBe(0);
  });

  it("the blockers leave the target open and nothing around it", () => {
    const { target } = registerVisible("summon-x10"); // at 100,200 80x40
    const { container } = render(TutorialCoach, {
      props: { step: pointStep, inVillage: false, onAdvance: () => {}, elementAt: () => target },
    });
    const boxes = [...container.querySelectorAll<HTMLElement>(".blk")].map((b) => ({
      left: parseFloat(b.style.left), top: parseFloat(b.style.top), width: parseFloat(b.style.width), height: parseFloat(b.style.height),
    }));
    const covered = (x: number, y: number) => boxes.some((b) => x >= b.left && x < b.left + b.width && y >= b.top && y < b.top + b.height);
    expect(covered(140, 220)).toBe(false); // the target
    expect(covered(185, 220)).toBe(true);  // 5 px right of it
    expect(covered(95, 220)).toBe(true);   // 5 px left
    expect(covered(140, 196)).toBe(true);  // 4 px above
    expect(covered(140, 244)).toBe(true);  // 4 px below
  });
});

// The stats panel and the reward slots are LOOKED at (`look`): pressing them
// does nothing, and a step waiting for that press left the player wondering
// what to do (the developer, 2026-10-19). A mouse resting on the target ends
// it, so does a tap anywhere on it, and so does LOOK_MS of it being there.
describe("TutorialCoach — a step that asks the player to look", () => {
  const look: TutorialStep = {
    id: "hero-stats", kind: "point", title: "t", body: "b", look: true,
    targets: [
      { id: "heroes-hero", text: "Select the Hero." },
      { id: "equip-stats", text: "Here are your Hero's stats." },
    ],
  };
  const press: TutorialStep = { ...look, look: undefined };
  const move = (x: number, y: number, pointerType = "mouse") => fireEvent.pointerMove(window, { clientX: x, clientY: y, pointerType });
  afterEach(() => vi.useRealTimers());

  /** The coach on `step` with `id` on screen at 100,200 80x40. */
  function coach(step: TutorialStep, id = "equip-stats") {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { target } = registerVisible(id);
    let advanced = 0;
    // the ask stays in flight, as it does until the next step arrives
    render(TutorialCoach, { props: { step, inVillage: false, onAdvance: () => { advanced++; return new Promise(() => {}); }, elementAt: () => target } });
    return { advanced: () => advanced };
  }

  it("ends on its own once its target has been on screen for LOOK_MS", async () => {
    const c = coach(look);
    await vi.advanceTimersByTimeAsync(LOOK_MS - 50);
    expect(c.advanced()).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(c.advanced()).toBe(1);
    await vi.advanceTimersByTimeAsync(LOOK_MS * 2);
    expect(c.advanced(), "once").toBe(1);
  });

  it("not while the pointer is still on the way there - only on the step's own target", async () => {
    const c = coach(look, "heroes-hero");
    await vi.advanceTimersByTimeAsync(LOOK_MS * 2);
    expect(c.advanced()).toBe(0);
  });

  it("ends on a mouse resting on the target, not on one that only crosses it", async () => {
    const c = coach(look);
    await move(140, 220);
    await vi.advanceTimersByTimeAsync(HOVER_MS / 2);
    await move(10, 10); // gone again
    await vi.advanceTimersByTimeAsync(HOVER_MS);
    expect(c.advanced()).toBe(0);
    await move(140, 220);
    await move(150, 225);
    await vi.advanceTimersByTimeAsync(HOVER_MS + 10);
    expect(c.advanced()).toBe(1);
  });

  it("a finger has no hover: its tap on the target is what ends it", async () => {
    const c = coach(look);
    await move(140, 220, "touch");
    await vi.advanceTimersByTimeAsync(HOVER_MS * 2);
    expect(c.advanced()).toBe(0);
    await fireEvent.pointerDown(window, { clientX: 140, clientY: 220 });
    await fireEvent.pointerUp(window, { clientX: 140, clientY: 220 });
    expect(c.advanced()).toBe(1);
  });

  it("a step without `look` waits for its press: no clock, no hover", async () => {
    const c = coach(press);
    await move(140, 220);
    await vi.advanceTimersByTimeAsync(LOOK_MS * 2);
    expect(c.advanced()).toBe(0);
  });
});
