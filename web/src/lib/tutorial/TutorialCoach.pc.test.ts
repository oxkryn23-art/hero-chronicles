/**
 * The coach on the PC layout (since 2026-10-19 the tutorial's fight there is
 * the PC battle HUD): a target's `pcText` is its line on the PC layout, its
 * `text` everywhere else; and a bar at the top stands under the PC HUD's turn
 * order, which runs across the top middle where the bar sat over it.
 */
import { render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import TutorialCoach from "./TutorialCoach.svelte";
import { clearTargets, registerTarget } from "./targets";
import { installPcLayout } from "../pcLayout";
import type { TutorialStep } from "../../../../src/game/types";
import { DEFAULT_CONFIG } from "../../../../src/game/config";

/** The PC layout on (or off), as main.ts installs it: a mouse and room. */
function pcLayoutOn(on: boolean) {
  installPcLayout(document, { matchMedia: () => ({ matches: on, addEventListener() {}, removeEventListener() {} }) } as unknown as Window);
}

afterEach(() => {
  clearTargets();
  pcLayoutOn(false);
  document.querySelectorAll(".pcb").forEach((e) => e.remove());
});

const speedStep = DEFAULT_CONFIG.tutorial.steps.find((s) => s.id === "battle-speed")!;
const skillStep = DEFAULT_CONFIG.tutorial.steps.find((s) => s.id === "battle-skill")!;

function visible(id: string, rect = { left: 900, top: 100, width: 90, height: 40 }) {
  const el = document.createElement("button");
  document.body.appendChild(el);
  registerTarget(id, () => ({ rect, hits: (e) => e === el, ready: true }));
  return el;
}

describe("TutorialCoach on the PC layout", () => {
  it("the speed and skill steps have a PC line, and the phone keeps the developer's", () => {
    for (const step of [speedStep, skillStep]) {
      const t = step.targets![0]!;
      expect(t.pcText, step.id).toBeTruthy();
      expect(t.pcText).not.toBe(t.text);
    }
    expect(speedStep.targets![0]!.text).toContain("“1×”, “2×” or “3×”");
    expect(speedStep.targets![0]!.pcText).toContain("“SPEED”");
  });

  it("says a target's pcText on the PC layout", () => {
    pcLayoutOn(true);
    const el = visible("battle-speedrow");
    render(TutorialCoach, { props: { step: speedStep as TutorialStep, inVillage: false, inBattle: true, onAdvance: () => {}, elementAt: () => el } });
    expect(screen.getByText(speedStep.targets![0]!.pcText!)).toBeTruthy();
    expect(screen.queryByText(speedStep.targets![0]!.text)).toBeNull();
  });

  it("says its text without the PC layout", () => {
    pcLayoutOn(false);
    const el = visible("battle-speedrow");
    render(TutorialCoach, { props: { step: speedStep as TutorialStep, inVillage: false, inBattle: true, onAdvance: () => {}, elementAt: () => el } });
    expect(screen.getByText(speedStep.targets![0]!.text)).toBeTruthy();
  });

  it("a bar at the top stands 10 px under the PC HUD's turn order", async () => {
    pcLayoutOn(true);
    const pcb = document.createElement("div");
    pcb.className = "pcb";
    const tl = document.createElement("div");
    tl.className = "tl";
    tl.getBoundingClientRect = () => ({ left: 600, top: 10, right: 1300, bottom: 96, width: 700, height: 86, x: 600, y: 10, toJSON() {} });
    pcb.appendChild(tl);
    document.body.appendChild(pcb);
    // a skill low on the screen: the bar goes to the top
    const el = visible("battle-skill0", { left: 800, top: window.innerHeight * 0.75, width: 100, height: 100 });
    const { container } = render(TutorialCoach, { props: { step: skillStep as TutorialStep, inVillage: false, inBattle: true, onAdvance: () => {}, elementAt: () => el } });
    await new Promise((r) => setTimeout(r, 50));
    const bar = container.querySelector<HTMLElement>(".bar.top")!;
    expect(bar).not.toBeNull();
    expect(bar.style.top).toBe("106px");
  });

  it("in the PC battle the bar stays under the turn order for a target anywhere but right below it", async () => {
    pcLayoutOn(true);
    const pcb = document.createElement("div");
    pcb.className = "pcb";
    const tl = document.createElement("div");
    tl.className = "tl";
    tl.getBoundingClientRect = () => ({ left: 300, top: 10, right: 700, bottom: 60, width: 400, height: 50, x: 300, y: 10, toJSON() {} });
    pcb.appendChild(tl);
    document.body.appendChild(pcb);
    // a target in the upper half, away from the bar: the bar still goes up (at the bottom it covered the heroes' plates)
    const side = visible("battle-skill0", { left: 20, top: 200, width: 60, height: 60 });
    const a = render(TutorialCoach, { props: { step: skillStep as TutorialStep, inVillage: false, inBattle: true, onAdvance: () => {}, elementAt: () => side } });
    await new Promise((r) => setTimeout(r, 50));
    expect(a.container.querySelector(".bar.top")).not.toBeNull();
    a.unmount();
    clearTargets();
    // a target right where the bar would stand: the bar goes down
    const under = visible("battle-skill0", { left: 480, top: 90, width: 60, height: 60 });
    const b = render(TutorialCoach, { props: { step: skillStep as TutorialStep, inVillage: false, inBattle: true, onAdvance: () => {}, elementAt: () => under } });
    await new Promise((r) => setTimeout(r, 50));
    expect(b.container.querySelector(".bar")).not.toBeNull();
    expect(b.container.querySelector(".bar.top")).toBeNull();
  });

  it("without the turn order a bar at the top keeps its own place", async () => {
    pcLayoutOn(true);
    const el = visible("battle-skill0", { left: 800, top: window.innerHeight * 0.75, width: 100, height: 100 });
    const { container } = render(TutorialCoach, { props: { step: skillStep as TutorialStep, inVillage: false, inBattle: true, onAdvance: () => {}, elementAt: () => el } });
    await new Promise((r) => setTimeout(r, 50));
    const bar = container.querySelector<HTMLElement>(".bar.top")!;
    expect(bar).not.toBeNull();
    expect(bar.style.top).toBe("");
  });
});
