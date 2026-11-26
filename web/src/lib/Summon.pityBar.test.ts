/**
 * The pity bar on the Summon screen stands ABOVE the platform the ritual drew.
 * It used to be pinned 112 px off the PC window's bottom, and the ritual's
 * canvas is drawn over this screen, so at 1280x680 it sat under the platform's
 * stairs with its count cut off (the developer, 2026-10-18). The host is a
 * stand-in here: it reports a platform top the way the real one does once the
 * scene has drawn (SummonRitualHost.test.ts checks that half).
 */
import { render } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AccountView } from "./api";
import { PITY_GAP } from "./summon/pityBar";

vi.mock("./summon/SummonRitualHost.svelte", async () => ({
  default: (await import("./summon/testStubs/RitualHostStub.svelte")).default,
}));

const Summon = (await import("./Summon.svelte")).default;

function account(over: Partial<AccountView> = {}): AccountView {
  return {
    id: "demo", gold: 0, energy: 120, scrolls: 0, premiumScrolls: 0, playerLevel: 1,
    playerXp: 0, playerXpPerLevel: 200, playerMaxLevel: 50,
    autoplayEnabled: false, autoplayCost: 200, autoplayUnlockLevel: 5,
    pity: 11, pityThreshold: 30, freeRollReady: true, freeRollInMs: 0,
    spellTiers: [], heroes: [],
    ...over,
  } as AccountView;
}
const noop = () => {};
const mount = (a: AccountView, pc = true) =>
  render(Summon, { props: { account: a, lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop, pc } });
const bar = (c: HTMLElement) => c.querySelector(".pity") as HTMLElement;

afterEach(() => { delete (globalThis as { __testPlatformTop?: number }).__testPlatformTop; });

describe("the Summon screen's pity bar", () => {
  it("stands above the platform the ritual reports, on the PC layout and off it", async () => {
    for (const pc of [true, false]) {
      (globalThis as { __testPlatformTop?: number }).__testPlatformTop = 431;
      const { container, unmount } = mount(account(), pc);
      await tick();
      // jsdom lays nothing out: header and bar are 0 px tall, so the bar's top
      // is the platform's top less the gap - a number only the report gives
      expect(bar(container).style.top, pc ? "PC" : "phone").toBe(`${431 - PITY_GAP}px`);
      unmount();
    }
  });

  it("says what the account's counter says, the threshold included", async () => {
    // 7 of 40: neither number is the config's 30 or a default
    const { container } = mount(account({ pity: 7, pityThreshold: 40 }));
    await tick();
    expect(bar(container).querySelector(".ptxt")!.textContent).toBe("Legendary guaranteed in 33 pulls");
    expect(bar(container).querySelector(".pnum")!.textContent).toBe("7/40");
    expect((bar(container).querySelector(".pfill") as HTMLElement).style.width).toBe("18%");
    expect(bar(container).classList.contains("near")).toBe(false);
  });

  it("pulses with few pulls left, and draws no fill at 0", async () => {
    const near = mount(account({ pity: 26 }));
    await tick();
    expect(bar(near.container).classList.contains("near")).toBe(true);
    near.unmount();
    const empty = mount(account({ pity: 0 }));
    await tick();
    expect(bar(empty.container).querySelector(".pfill")).toBeNull();
    expect(bar(empty.container).querySelector(".ptxt")!.textContent).toBe("Legendary guaranteed in 30 pulls");
  });
});
