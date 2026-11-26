/**
 * The reward's chest always has something to press.
 *
 * On a slow connection the chest scene's ~3.5 MB of pictures were still on
 * their way at the tutorial's VICTORY: the scene never booted, the tutorial's
 * chest never opens itself (`requireTap`), and "Select the chest" had nothing
 * to point at - in 4 runs of 4. The reward now gives the scene
 * CHEST_READY_MS to say it is drawn (ChestScene's onReady); past that, or on a
 * boot that threw (onFailed), it shows its own button - the no-WebGL path,
 * which is the tutorial's `chest-open` target.
 *
 * The scene is a stub here that does what each test says: jsdom has no WebGL,
 * and the real scene would take the no-WebGL path at once, which is not what
 * is being tested.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type SceneProps = { onReady?: () => void; onFailed?: () => void; onNoWebgl?: () => void };
let scene: SceneProps = {};
vi.mock("./ChestScene.svelte", () => ({
  default: (_anchor: unknown, props: SceneProps) => {
    scene = props;
  },
}));
vi.mock("./audio", () => ({
  play: () => ({ stop: () => {}, duration: 0.1 }),
  stopCue: () => {},
  cueDuration: () => 0.1,
  audioDebugOn: () => false,
}));

import ChestReward from "./ChestReward.svelte";
import { CHEST_READY_MS } from "./chestTiming";
import { probeTarget, clearTargets } from "./tutorial/targets";

function open(props: Record<string, unknown> = {}) {
  return render(ChestReward, { props: { heroes: [], gold: 10, xp: 10, onContinue: vi.fn(), requireTap: true, ...props } });
}
const button = (c: HTMLElement) => c.querySelector(".opennow") as HTMLElement | null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
  scene = {};
});
afterEach(() => {
  vi.useRealTimers();
  clearTargets();
});

describe("the chest scene that is never drawn", () => {
  it("gets the reward's own button after CHEST_READY_MS, and the button opens it", async () => {
    const { container: c } = open();
    await vi.advanceTimersByTimeAsync(CHEST_READY_MS - 1);
    expect(button(c), "not before its time: a scene still booting keeps its chance").toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(button(c)).not.toBeNull();
    expect(c.querySelector(".openlabel")?.textContent).toBe("OPEN THE CHEST");
    await fireEvent.click(button(c)!);
    await vi.advanceTimersByTimeAsync(0);
    expect(c.querySelector(".panel"), "the reward panel").not.toBeNull();
  });

  it("is the tutorial's chest-open target then (the box the button fills)", async () => {
    const { container: c } = open();
    await vi.advanceTimersByTimeAsync(CHEST_READY_MS);
    const box = c.querySelector(".chestwrap") as HTMLElement;
    box.getBoundingClientRect = () => ({ left: 10, top: 10, width: 100, height: 100, right: 110, bottom: 110, x: 10, y: 10, toJSON: () => ({}) });
    expect(probeTarget("chest-open", () => button(c))).not.toBeNull();
  });

  it("a boot that threw gets the button at once", async () => {
    const { container: c } = open();
    await vi.advanceTimersByTimeAsync(0);
    scene.onFailed?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(button(c)).not.toBeNull();
  });

  it("tells the tutorial player to select it, not to tap it", async () => {
    const { container: c } = open();
    expect(c.querySelector(".hint")?.textContent).toBe("Select the chest");
    const other = open({ requireTap: false }).container;
    expect(other.querySelector(".hint")?.textContent).toBe("Select the chest — or wait");
  });
});

describe("the chest scene that is drawn in time", () => {
  it("keeps the animated chest: no button of the reward's own", async () => {
    const { container: c } = open();
    await vi.advanceTimersByTimeAsync(100);
    scene.onReady?.();
    await vi.advanceTimersByTimeAsync(CHEST_READY_MS * 2);
    expect(button(c)).toBeNull();
  });

  it("a failure after it was drawn changes nothing", async () => {
    const { container: c } = open();
    scene.onReady?.();
    scene.onFailed?.();
    await vi.advanceTimersByTimeAsync(CHEST_READY_MS * 2);
    expect(button(c)).toBeNull();
  });
});
