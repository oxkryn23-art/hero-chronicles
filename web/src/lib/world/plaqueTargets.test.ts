/**
 * The world map's plaque as the tutorial's "Select Nelychbo" target.
 *
 * The real coach on the real step from the config, over a plaque registered
 * the way WorldMapScene.svelte registers it, on a stand-in for Start.js's
 * scene (Phaser itself does not run here). What must hold: the step ends when
 * the plaque ACTS — Start.js's `region:enter`, which is what opens the region
 * menu — and never on a press the coach saw on its ring, because Phaser
 * decides on its own whether that press hit the plaque.
 */

import { fireEvent, render } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import TutorialCoach from "../tutorial/TutorialCoach.svelte";
import { clearTargets, registerTarget } from "../tutorial/targets";
import { plaqueEntered, plaqueProbe, plaqueTargetId, type PlaqueScene } from "./plaqueTargets";
import { DEFAULT_CONFIG } from "../../../../src/game/config";

afterEach(() => clearTargets());

const pickRegion = DEFAULT_CONFIG.tutorial.steps.find((s) => s.id === "pick-region")!;

/** Start.js's scene at rest, Nelychbo unlocked, its plaque's zone at 400,480 200x60. */
function mapAtRest() {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 700, right: 1000, bottom: 700, x: 0, y: 0, toJSON: () => ({}) });
  document.body.appendChild(canvas);
  const game = { canvas, scale: { width: 1000, height: 700 } };
  const zone = { active: true, getBounds: () => ({ x: 400, y: 480, width: 200, height: 60 }) };
  const panEffect = { isRunning: false };
  const zoomEffect = { isRunning: false };
  const onRender: Array<() => void> = [];
  const cam = { x: 0, y: 0, zoom: 1, scrollX: 0, scrollY: 0, worldView: { x: 0, y: 0 }, panEffect, zoomEffect };
  const scene: PlaqueScene = {
    cameras: { main: cam },
    plaques: { nelychbo: { hit: zone } },
    locked: new Set(["hellvorge"]),
    input: { enabled: true },
    events: { on: (event, fn) => { if (event === "render") onRender.push(fn); } },
  };
  const off = registerTarget(plaqueTargetId("nelychbo"), () => plaqueProbe(game, scene, "nelychbo"));
  /** Phaser draws a frame of the scene, as its camera is now. */
  const draw = () => { for (const fn of onRender) fn(); };
  plaqueProbe(game, scene, "nelychbo"); // what the first frame's probe does
  draw();
  return { canvas, scene, cam, panEffect, zoomEffect, draw, off };
}

const press = async (x: number, y: number) => {
  await fireEvent.pointerDown(window, { clientX: x, clientY: y });
  await fireEvent.pointerUp(window, { clientX: x, clientY: y });
};
const nextFrames = () => new Promise((r) => setTimeout(r, 60));

describe("the world map's plaque as a tutorial target", () => {
  it("the step is the one this test is about", () => {
    expect(pickRegion.kind).toBe("point");
    expect(pickRegion.targets?.at(-1)?.id).toBe("map-nelychbo");
  });

  // Found live: the unlock reveal left the camera moving after the plaque
  // turned pressable; a press on the ring counted here, Phaser found nothing
  // under it, and the next step pointed into a menu that never opened.
  it("a press on the ring does not end the step; the plaque entering its region does", async () => {
    const { canvas } = mapAtRest();
    let advanced = 0;
    const { container } = render(TutorialCoach, {
      props: { step: pickRegion, inVillage: false, onAdvance: () => advanced++, elementAt: () => canvas },
    });
    expect(container.querySelector(".coach")?.getAttribute("data-target")).toBe("map-nelychbo");

    await press(500, 510); // the middle of the ring
    expect(advanced).toBe(0);

    plaqueEntered("hellvorge"); // another plaque acting is not this step
    expect(advanced).toBe(0);

    plaqueEntered("nelychbo");
    expect(advanced).toBe(1);
  });

  it("shows no pointer while the camera is still panning or zooming", async () => {
    const { canvas, panEffect, zoomEffect } = mapAtRest();
    zoomEffect.isRunning = true;
    const { container } = render(TutorialCoach, {
      props: { step: pickRegion, inVillage: false, onAdvance: () => {}, elementAt: () => canvas },
    });
    const pointedAt = () => container.querySelector(".coach")?.getAttribute("data-target");
    expect(pointedAt()).toBe("");

    zoomEffect.isRunning = false;
    panEffect.isRunning = true;
    await nextFrames();
    expect(pointedAt()).toBe("");

    panEffect.isRunning = false;
    await nextFrames();
    expect(pointedAt()).toBe("map-nelychbo");
  });

  // Found live once the reveal's own effects were reset: its `finally` set
  // zoom 1 from a timer, between two frames; the plaque turned ready at once,
  // the ring was drawn from the new zoom, and Phaser - still hit-testing the
  // zoomed frame - found nothing under a press on it.
  it("shows no pointer between a camera change and the frame that draws it", async () => {
    const { canvas, cam, draw } = mapAtRest();
    const { container } = render(TutorialCoach, {
      props: { step: pickRegion, inVillage: false, onAdvance: () => {}, elementAt: () => canvas },
    });
    const pointedAt = () => container.querySelector(".coach")?.getAttribute("data-target");
    expect(pointedAt()).toBe("map-nelychbo");

    cam.zoom = 1.3; cam.scrollY = 50; // changed outside the game loop
    await nextFrames();
    expect(pointedAt()).toBe("");

    draw();
    await nextFrames();
    expect(pointedAt()).toBe("map-nelychbo");
  });

  it("shows no pointer before the scene has drawn a frame", () => {
    const canvas = document.createElement("canvas");
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 700, right: 1000, bottom: 700, x: 0, y: 0, toJSON: () => ({}) });
    document.body.appendChild(canvas);
    const scene: PlaqueScene = {
      cameras: { main: { x: 0, y: 0, zoom: 1, scrollX: 0, scrollY: 0, worldView: { x: 0, y: 0 } } },
      plaques: { nelychbo: { hit: { active: true, getBounds: () => ({ x: 400, y: 480, width: 200, height: 60 }) } } },
      locked: new Set(),
      input: { enabled: true },
      events: { on: () => {} },
    };
    registerTarget(plaqueTargetId("nelychbo"), () => plaqueProbe({ canvas, scale: { width: 1000, height: 700 } }, scene, "nelychbo"));
    const { container } = render(TutorialCoach, {
      props: { step: pickRegion, inVillage: false, onAdvance: () => {}, elementAt: () => canvas },
    });
    expect(container.querySelector(".coach")?.getAttribute("data-target")).toBe("");
  });

  it("shows no pointer while the scene's input is off or the region is locked", async () => {
    const { canvas, scene } = mapAtRest();
    scene.input!.enabled = false;
    const { container } = render(TutorialCoach, {
      props: { step: pickRegion, inVillage: false, onAdvance: () => {}, elementAt: () => canvas },
    });
    const pointedAt = () => container.querySelector(".coach")?.getAttribute("data-target");
    expect(pointedAt()).toBe("");

    scene.input!.enabled = true;
    scene.locked!.add("nelychbo");
    await nextFrames();
    expect(pointedAt()).toBe("");

    scene.locked!.delete("nelychbo");
    await nextFrames();
    expect(pointedAt()).toBe("map-nelychbo");
  });
});
