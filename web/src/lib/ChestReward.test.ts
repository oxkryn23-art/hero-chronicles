/**
 * The reward scene's sequence (the developer, 2026-10-02): the gold counts for
 * exactly as long as its sound, then the XP, then the level-ups with one
 * sound - and a click during any of it ends it at once, silences it, and
 * presses nothing.
 *
 * The audio module is replaced by a recorder, so "which sound, when, and was
 * it stopped" is a list rather than an opinion. jsdom has no WebGL, so the
 * chest is the no-WebGL path: a plain button that opens it.
 */
import { installPcLayout } from "./pcLayout";
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let durations: Record<string, number | null> = {};
vi.mock("./audio", () => ({
  play: (cue: string) => {
    calls.push(`play ${cue}`);
    const d = durations[cue] ?? null;
    return { stop: () => calls.push(`stop ${cue}`), duration: d };
  },
  stopCue: (cue: string) => calls.push(`stopCue ${cue}`),
  cueDuration: (cue: string) => durations[cue] ?? null,
  audioDebugOn: () => false,
}));

import ChestReward from "./ChestReward.svelte";
import TutorialCoach from "./tutorial/TutorialCoach.svelte";
import { clearTargets } from "./tutorial/targets";
import { CUE_CLIP } from "./audio/levels";
import { AFTER_CHEST_SOUND_MS, CREAK_DELAY_MS } from "./chestTiming";

/**
 * The no-WebGL chest opens at once: its creak (after CREAK_DELAY_MS) and its
 * glow start together, and the gold waits for the panel (450 ms) AND for the
 * last of them to end, plus AFTER_CHEST_SOUND_MS - it never counts over the
 * glow. From the constants, so a retimed clip moves this with it.
 */
const GOLD_AT = Math.max(
  450,
  Math.max(CREAK_DELAY_MS + CUE_CLIP["reward.chest"]!.duration * 1000, CUE_CLIP["reward.chest.glow"]!.duration * 1000) + AFTER_CHEST_SOUND_MS,
);

// Ann and Bo levelled up; each hero's own XP (40, 0, none) is never the
// player's 400, so a panel that showed the player's XP is caught. Di was
// already at the level cap.
const heroes = [
  { id: "a", name: "Ann", element: null, leveledUp: true, xp: 40 },
  { id: "b", name: "Bo", element: null, leveledUp: true, xp: 0 },
  { id: "c", name: "Cy", element: null },
  { id: "d", name: "Di", element: null, xp: 0, atCap: true },
];

function open(props: Record<string, unknown> = {}) {
  const onContinue = vi.fn();
  const r = render(ChestReward, { props: { heroes, gold: 1000, xp: 400, onContinue, ...props } });
  return { ...r, onContinue };
}
const text = (c: HTMLElement, sel: string) => c.querySelector(sel)?.textContent ?? "";
const plays = () => calls.filter((c) => c.startsWith("play ")).map((c) => c.slice(5));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  calls.length = 0;
  durations = { "reward.gold": 1.9, "reward.xp": 1.9, "reward.levelup": 0.8 };
});
afterEach(() => vi.useRealTimers());

async function openChest(c: HTMLElement) {
  await vi.advanceTimersByTimeAsync(0); // the WebGL probe fails, the fallback button appears
  const btn = c.querySelector(".opennow") as HTMLElement;
  await fireEvent.click(btn);
}

describe("the reward sequence", () => {
  it("chest, then gold for the gold sound's length, then XP for its own, then one level-up", async () => {
    const { container: c } = open();
    await openChest(c);
    expect(plays(), "the glow at once").toEqual(["reward.chest.glow"]);
    await vi.advanceTimersByTimeAsync(CREAK_DELAY_MS);
    expect(plays(), "the creak after its delay").toEqual(["reward.chest.glow", "reward.chest"]);
    expect(text(c, ".goldnum")).toBe("0");

    await vi.advanceTimersByTimeAsync(GOLD_AT - CREAK_DELAY_MS - 1);
    expect(plays(), "no gold while the chest still sounds").not.toContain("reward.gold");
    await vi.advanceTimersByTimeAsync(1); // the chest is quiet and the panel in: the gold starts
    expect(plays()).toEqual(["reward.chest.glow", "reward.chest", "reward.gold"]);
    await vi.advanceTimersByTimeAsync(1899);
    expect(text(c, ".goldnum"), "not finished a ms early").not.toBe("1,000");
    expect(text(c, ".xpnum"), "and the XP has not started").toBe("0");
    await vi.advanceTimersByTimeAsync(1);
    expect(text(c, ".goldnum")).toBe("1,000");
    expect(plays()).toEqual(["reward.chest.glow", "reward.chest", "reward.gold", "reward.xp"]);
    expect(c.querySelector(".lvup"), "no level-up before the XP").toBeNull();

    await vi.advanceTimersByTimeAsync(1900);
    expect(text(c, ".xpnum")).toBe("400");
    // two heroes levelled up: both labels, ONE sound
    expect(c.querySelectorAll(".lvup")).toHaveLength(2);
    expect(plays()).toEqual(["reward.chest.glow", "reward.chest", "reward.gold", "reward.xp", "reward.levelup"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(plays(), "nothing more after the level-up").toHaveLength(5);
  });

  it("counts for the file's length, whatever it is", async () => {
    durations["reward.gold"] = 1.2;
    const { container: c } = open();
    await openChest(c);
    await vi.advanceTimersByTimeAsync(GOLD_AT + 1199);
    expect(text(c, ".goldnum")).not.toBe("1,000");
    await vi.advanceTimersByTimeAsync(1);
    expect(text(c, ".goldnum")).toBe("1,000");
  });

  it("with no file to measure, counts for the 1.9 s fallback", async () => {
    durations = {};
    const { container: c } = open();
    await openChest(c);
    await vi.advanceTimersByTimeAsync(GOLD_AT + 1899);
    expect(text(c, ".goldnum")).not.toBe("1,000");
    await vi.advanceTimersByTimeAsync(1);
    expect(text(c, ".goldnum")).toBe("1,000");
  });

  it("no level-up, no level-up sound", async () => {
    const { container: c } = open({ heroes: heroes.map((h) => ({ ...h, leveledUp: false })) });
    await openChest(c);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(plays()).not.toContain("reward.levelup");
  });

  for (const [when, at] of [["mid-gold", GOLD_AT + 950], ["mid-XP", GOLD_AT + 1900 + 950], ["during the level-up", GOLD_AT + 3800 + 400]] as const) {
    it(`a click ${when} stops every sound, shows the end, presses nothing, and nothing sounds after`, async () => {
      const { container: c, onContinue } = open();
      await openChest(c);
      await vi.advanceTimersByTimeAsync(at);
      const before = plays().length;

      const cont = c.querySelector(".pbtn.cont") as HTMLElement;
      await fireEvent.pointerDown(cont);
      await fireEvent.click(cont);
      expect(onContinue, "the skip pressed Continue").not.toHaveBeenCalled();
      for (const cue of ["reward.chest", "reward.chest.glow", "reward.gold", "reward.xp", "reward.levelup"]) expect(calls).toContain(`stopCue ${cue}`);
      expect(text(c, ".goldnum")).toBe("1,000");
      expect(text(c, ".xpnum")).toBe("400");
      expect(c.querySelectorAll(".lvup")).toHaveLength(2);

      await vi.advanceTimersByTimeAsync(10_000);
      expect(plays().length, "a sound after the skip").toBe(before);

      // the NEXT click is the player's own
      await fireEvent.pointerDown(cont);
      await fireEvent.click(cont);
      expect(onContinue).toHaveBeenCalledTimes(1);
    });
  }

  // A press that skips nothing is the player's own, even right after a skip
  // press that never became a click (dragged off, or a touch the browser
  // cancelled): that one's click is not coming, so it must not eat this one.
  it("a skip press with no click does not eat the next press's click", async () => {
    const { container: c, onContinue } = open();
    await openChest(c);
    await vi.advanceTimersByTimeAsync(GOLD_AT + 950);
    const cont = c.querySelector(".pbtn.cont") as HTMLElement;
    await fireEvent.pointerDown(cont); // the skip; no click follows
    await vi.advanceTimersByTimeAsync(300);
    await fireEvent.pointerDown(cont);
    await fireEvent.click(cont);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });
});

// The tutorial's "Select Continue" step and the count's skip, together. The
// skip press presses nothing, so it must not complete the step either: the
// server moved on to "open Heroes" while the victory screen stayed up, and
// the tutorial could not go on (found live on 2026-10-04, step 27).
describe("the tutorial's Continue step", () => {
  afterEach(() => clearTargets());

  it("completes only on the press that really leaves the screen", async () => {
    // The coach first, as in the game: it is up for the whole tutorial, so its
    // window listeners are there long before the reward screen adds its own.
    // The other order hides the bug - the screen's skip then stops the press
    // before the coach ever sees it.
    const onAdvance = vi.fn();
    render(TutorialCoach, {
      props: {
        step: {
          id: "leave-rewards", kind: "point", title: "t", body: "b",
          targets: [{ id: "chest-continue", text: "Select Continue." }],
        },
        inVillage: false, inBattle: true, onAdvance,
        elementAt: () => document.querySelector(".pbtn.cont span"),
      },
    });
    const { container: c, onContinue } = open();
    await openChest(c);
    await vi.advanceTimersByTimeAsync(GOLD_AT + 950); // mid-gold
    const cont = c.querySelector(".pbtn.cont") as HTMLElement;
    // jsdom lays nothing out: give Continue a box for the coach to find
    vi.spyOn(cont, "getBoundingClientRect").mockReturnValue(new DOMRect(300, 300, 300, 100));
    await vi.advanceTimersByTimeAsync(50); // the coach's per-frame probe finds it
    expect(document.querySelector(".coach")?.getAttribute("data-target")).toBe("chest-continue");

    const pressContinue = async () => {
      await fireEvent.pointerDown(cont, { clientX: 450, clientY: 350 });
      await fireEvent.pointerUp(cont, { clientX: 450, clientY: 350 });
      await fireEvent.click(cont, { clientX: 450, clientY: 350 });
    };
    await pressContinue(); // ends the count, and nothing else
    expect(onContinue, "the skip pressed Continue").not.toHaveBeenCalled();
    expect(onAdvance, "the step completed on a press that left nothing").not.toHaveBeenCalled();

    await pressContinue(); // the player's own press
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onAdvance).toHaveBeenCalledTimes(1);
  });
});

describe("whose XP is whose", () => {
  const xpLines = (c: HTMLElement) => [...c.querySelectorAll(".hpanel")].map((p) => p.querySelector(".xpgain")?.textContent ?? null);

  it("each hero shows its OWN hero XP, counted with the XP step; the player's is apart and labelled", async () => {
    const { container: c } = open();
    await openChest(c);
    await vi.advanceTimersByTimeAsync(GOLD_AT + 1900); // gold done, XP starts
    expect(xpLines(c)).toEqual(["+0 XP", "+0 XP", null, "MAX"]);
    await vi.advanceTimersByTimeAsync(950); // half the XP count
    const half = Number(xpLines(c)[0]!.replace(/[^0-9]/g, ""));
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(40);
    await vi.advanceTimersByTimeAsync(950);
    // 40 and 0 are the heroes' own; a hero the settlement did not name shows
    // nothing; one at the cap says so
    expect(xpLines(c)).toEqual(["+40 XP", "+0 XP", null, "MAX"]);
    expect(text(c, ".xpnum")).toBe("400");
    expect(text(c, ".xplabel")).toBe("Player XP");
  });

  it("a skip shows each hero's own final XP", async () => {
    const { container: c } = open();
    await openChest(c);
    await vi.advanceTimersByTimeAsync(GOLD_AT + 950);
    await fireEvent.pointerDown(c.querySelector(".chestreward") as HTMLElement);
    expect(xpLines(c)).toEqual(["+40 XP", "+0 XP", null, "MAX"]);
  });
});

// The developer, 2026-10-03: a slot showed its glow with nothing in it - a
// material, which has no art. A slot is an empty frame or an item with an icon.
describe("a reward slot", () => {
  it("never shows a drop as its glow alone: a drop without art gets the stand-in icon", async () => {
    const drops = [
      { src: "/items/ring_common.png", label: "common ring", glow: "common" },
      { src: null, label: "upgradeq1 ×3", glow: "neutral" },
    ];
    const { container: c } = open({ drops });
    await openChest(c);
    await vi.advanceTimersByTimeAsync(1000);
    const slots = [...c.querySelectorAll(".islot")];
    expect(slots.length).toBeGreaterThanOrEqual(2);
    const icons = slots.map((s) => s.querySelector(".iart")?.getAttribute("src") ?? null);
    expect(icons[0]).toBe("/items/ring_common.png");
    expect(icons[1]).toBe("/items/placeholder-material.png");
    // and every slot that glows has an icon
    for (const s of slots) if (s.querySelector(".iglow")) expect(s.querySelector(".iart")).toBeTruthy();
  });
});

// A lost fight (outside the tutorial) is this scene as DEFEAT (the developer, 2026-10-31):
// the same splash, frame, chest and count, in crimson, the chest dark and with no light.
describe("a defeat", () => {
  const lost = { defeat: true, title: "DEFEAT", gold: 85, xp: 12, heroes: heroes.map((h) => ({ ...h, leveledUp: false })) };

  it("is the victory's scene: the chest on the splash, then the panel with its chest, slots and count, with no chest sound", async () => {
    const { container: c } = open(lost);
    await vi.advanceTimersByTimeAsync(0);
    const h1 = c.querySelector(".splash h1")!;
    expect(h1.textContent).toBe("DEFEAT");
    expect(h1.classList.contains("defeat")).toBe(true);
    expect(c.querySelector(".chestwrap"), "the chest stands on the splash").not.toBeNull();

    await vi.advanceTimersByTimeAsync(5000 + 2499);
    expect(c.querySelector(".splash"), "as long as the victory's").not.toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(c.querySelector(".splash")).toBeNull();
    expect(c.querySelector(".ptitle")?.textContent).toBe("DEFEAT");
    expect(c.querySelector(".ptitle")?.classList.contains("defeat")).toBe(true);
    expect(c.querySelector(".chestimg")?.classList.contains("dim"), "its chest, dark").toBe(true);
    expect(c.querySelector(".chestglow"), "and no light on it").toBeNull();
    expect(c.querySelectorAll(".items .islot"), "the same four slots").toHaveLength(4);
    expect(c.querySelectorAll(".items .iart"), "and nothing in them").toHaveLength(0);
    expect(c.querySelector(".clock"), "the same clock").not.toBeNull();
    expect(c.querySelector(".chestreward")?.classList.contains("defeat"), "the crimson frame's hook").toBe(true);

    await vi.advanceTimersByTimeAsync(449);
    expect(plays()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(plays()).toEqual(["reward.gold"]);
    await vi.advanceTimersByTimeAsync(1900 + 1900);
    expect(text(c, ".goldnum")).toBe("85");
    expect(text(c, ".xpnum")).toBe("12");
    expect(plays(), "never reward.chest or its glow").toEqual(["reward.gold", "reward.xp"]);
  });

  it("a tap on the chest brings the panel in, as on a victory", async () => {
    const { container: c } = open(lost);
    await vi.advanceTimersByTimeAsync(0);
    await fireEvent.click(c.querySelector(".splash .opennow") as HTMLElement);
    expect(c.querySelector(".ptitle")?.textContent).toBe("DEFEAT");
  });

  it("a lost Arena match shows its rows and its note in place of a run's, and counts nothing", async () => {
    const rows = [{ label: "Elo", value: "179 → 163" }, { label: "Arena Points", value: "2" }];
    const onContinue = vi.fn();
    const { container: c } = open({ ...lost, gold: 0, xp: 0, matchRows: rows, matchNote: "Why it paid nothing", onContinue });
    await vi.advanceTimersByTimeAsync(0);
    await fireEvent.click(c.querySelector(".splash .opennow") as HTMLElement);
    expect([...c.querySelectorAll(".crow")].map((r) => r.textContent)).toEqual(["Elo179 → 163", "Arena Points2"]);
    expect(text(c, ".matchnote")).toBe("Why it paid nothing");
    expect(c.querySelector(".rewardrow"), "the gold and XP count is a run's").toBeNull();
    expect(c.querySelector(".pbtn.play")).toBeNull();
    await vi.advanceTimersByTimeAsync(5000);
    expect(plays(), "no counting sounds").toEqual([]);
    await fireEvent.click(c.querySelector(".pbtn.cont") as HTMLElement);
    expect(onContinue).toHaveBeenCalled();
  });

  it("the keys of a match's result work on the PC layout: Enter and Esc leave, a repeat does not", async () => {
    const stopPc = installPcLayout(document, { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) } as never);
    try {
      const onContinue = vi.fn();
      open({ ...lost, matchRows: [{ label: "Elo", value: "1" }], onContinue });
      await fireEvent.keyDown(window, { key: "Enter", repeat: true });
      expect(onContinue).not.toHaveBeenCalled();
      await fireEvent.keyDown(window, { key: "Escape" });
      expect(onContinue).toHaveBeenCalledTimes(1);
      const other = vi.fn();
      open({ ...lost, onContinue: other });
      await fireEvent.keyDown(window, { key: "Enter" });
      expect(other, "a run's result keeps its own way out").not.toHaveBeenCalled();
    } finally { stopPc(); }
  });

  it("a victory still shows its chest and its gold title", async () => {
    const { container: c } = open();
    await vi.advanceTimersByTimeAsync(0);
    const h1 = c.querySelector(".splash h1")!;
    expect(h1.textContent).toBe("VICTORY");
    expect(h1.classList.contains("defeat")).toBe(false);
    expect(c.querySelector(".chestwrap")).not.toBeNull();
  });
});
