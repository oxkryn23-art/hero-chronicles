/**
 * A tutorial step on a village button or building ends when its screen opens.
 *
 * Found 2026-10-04: a press 5 px to the right of "Heroes" - inside the coach's
 * margin, outside the button - completed `open-heroes` while the player stayed
 * in the village, and the next step had nothing to point at.
 */

import { fireEvent, render } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import TutorialCoach from "./TutorialCoach.svelte";
import { clearTargets, registerTarget } from "./targets";
import { VILLAGE_TARGET, villageTargets } from "./villageTargets";
import { DEFAULT_CONFIG } from "../../../../src/game/config";

afterEach(() => clearTargets());

const pointSteps = DEFAULT_CONFIG.tutorial.steps.filter((s) => s.kind === "point");
const lastTarget = (s: (typeof pointSteps)[number]) => s.targets?.at(-1)?.id ?? "";
const isVillageControl = (id: string) => id.startsWith("nav-") || id.startsWith("village-");
const villageSteps = pointSteps.filter((s) => isVillageControl(lastTarget(s)));
const tabOf = (id: string) => Object.entries(VILLAGE_TARGET).find(([, t]) => t === id)?.[0];

/** The control the way World.svelte registers it: a button at 100,200 80x40. */
function villageButton(id: string) {
  const button = document.createElement("button");
  document.body.appendChild(button);
  registerTarget(id, () => ({
    rect: { left: 100, top: 200, width: 80, height: 40 },
    hits: (e) => e === button,
    ready: true,
  }));
  return button;
}

const press = async (x: number, y: number) => {
  await fireEvent.pointerDown(window, { clientX: x, clientY: y });
  await fireEvent.pointerUp(window, { clientX: x, clientY: y });
};

describe("tutorial steps on the village's controls", () => {
  it("covers every step whose last target is a village control", () => {
    expect(villageSteps.map((s) => s.id)).toEqual(
      expect.arrayContaining(["open-shop", "open-summon", "open-heroes", "to-adventure", "to-heroes-again"]),
    );
    for (const s of villageSteps) expect(tabOf(lastTarget(s)), `${s.id} -> ${lastTarget(s)}`).toBeDefined();
  });

  it.each(villageSteps.map((s) => [s.id, s] as const))(
    "%s ends when its screen opens, not on a press on or beside the control",
    async (_id, step) => {
      const target = lastTarget(step);
      const button = villageButton(target);
      const village = villageTargets();
      let advanced = 0;
      render(TutorialCoach, {
        props: { step, inVillage: true, onAdvance: () => { advanced++; }, elementAt: () => button },
      });

      await press(140, 220); // the middle of the control
      await press(185, 220); // 5 px right of it, inside the coach's margin
      expect(advanced).toBe(0);

      village.opened("ranking"); // another screen opening is not this step
      expect(advanced).toBe(0);

      village.opened(tabOf(target)!);
      expect(advanced).toBe(1);
      village.stop();
    },
  );

  it("App reports the screen it opens, at the moment it opens it", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(process.cwd(), "src", "App.svelte"), "utf8");
    expect(src).toMatch(/const village = villageTargets\(\);/);
    expect(src).toMatch(/activeScreen = t;\s*\n\s*village\.opened\(t\);/);
  });
});
