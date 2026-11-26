/**
 * The chest's own moments, as the live scene plays them (jsdom has no WebGL, so a stand-in
 * calls them): a lost fight's chest goes through them dark and silent, the defeat's own
 * sound alone (Battle.svelte playOutcome); a victory's sounds as ever.
 */
import { render } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const plays: string[] = [];
vi.mock("./audio", () => ({
  play: (cue: string) => { plays.push(cue); return { stop: () => {}, duration: 1 }; },
  stopCue: () => {},
  cueDuration: () => 1,
  audioDebugOn: () => false,
}));
vi.mock("./ChestScene.svelte", async () => ({ default: (await import("./test/ChestSceneStub.svelte")).default }));

import ChestReward from "./ChestReward.svelte";

const scene = () => (globalThis as any).__chestSceneStub;
beforeEach(() => { plays.length = 0; vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

async function playChest(props: Record<string, unknown>) {
  render(ChestReward, { props: { heroes: [], gold: 0, xp: 0, onContinue: () => {}, ...props } });
  await vi.advanceTimersByTimeAsync(0);
  scene().onOpening();
  await vi.advanceTimersByTimeAsync(300);
  scene().onLidOpen();
  await vi.advanceTimersByTimeAsync(0);
  return plays.filter((c) => c.startsWith("reward.chest"));
}

describe("the chest's moments", () => {
  it("a defeat's chest is told to be dark, and makes no sound", async () => {
    expect(await playChest({ defeat: true, title: "DEFEAT" })).toEqual([]);
    expect(scene().dim).toBe(true);
  });
  it("a victory's has its light and both its sounds", async () => {
    expect(await playChest({})).toEqual(expect.arrayContaining(["reward.chest", "reward.chest.glow"]));
    expect(scene().dim).toBe(false);
  });
  it("the chest's end brings the defeat's panel in, as a victory's", async () => {
    const { container } = render(ChestReward, { props: { heroes: [], gold: 0, xp: 0, defeat: true, title: "DEFEAT", onContinue: () => {} } });
    await vi.advanceTimersByTimeAsync(0);
    scene().onOpened();
    await vi.advanceTimersByTimeAsync(0);
    expect(container.querySelector(".ptitle")?.textContent).toBe("DEFEAT");
  });
});
