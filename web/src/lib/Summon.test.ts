/**
 * Summon screen: pity display, free-roll readiness (server-driven), scroll
 * gating, and the pull reveal.
 */

import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import Summon from "./Summon.svelte";
import type { AccountView, SummonResultView } from "./api";

function account(over: Partial<AccountView> = {}): AccountView {
  return {
    id: "demo", gold: 0, energy: 120, scrolls: 0, premiumScrolls: 0, playerLevel: 1,
    playerXp: 0, playerXpPerLevel: 200, playerMaxLevel: 50,
    autoplayEnabled: false, autoplayCost: 200, autoplayUnlockLevel: 5,
    pity: 12, pityThreshold: 30, freeRollReady: true, freeRollInMs: 0,
    spellTiers: [{ requiredLevel: 5, goldCost: 500 }, { requiredLevel: 10, goldCost: 1500 }],
    heroes: [],
    ...over,
  } as AccountView;
}
const summonBtn = () => screen.getByRole("button", { name: /^SUMMON (FREE|1)$/ }) as HTMLButtonElement;
const noop = () => {};
/** Not pressable: greyed by a lock (lockHint.ts) or plainly disabled. */
const shut = (b: HTMLButtonElement) => b.disabled || b.getAttribute("aria-disabled") === "true";

describe("Summon screen", () => {
  // A pull costs the free roll or a scroll on the server (summon.ts), never
  // Gold: the screen shows that and no other price.
  it("shows what a pull really spends: FREE with the free roll, else 1 scroll, 10 for the x10 - no Gold", async () => {
    const { container, unmount } = render(Summon, { props: { account: account({ scrolls: 12 }), lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop } });
    expect(summonBtn().textContent!.replace(/\s+/g, " ").trim()).toBe("SUMMON FREE");
    expect(screen.getByRole("button", { name: /^SUMMON ×10 10$/ })).toBeTruthy();
    // The header's balance shows Gold; the cards and the buttons do not.
    const priced = [...container.querySelectorAll(".card, .actions")].map((e) => e.innerHTML).join("");
    expect(priced).toContain("scroll-basic.png");
    expect(priced).not.toMatch(/\/hud\/gold\.png|\/hud\/host\.png|8,000|80,000/);
    unmount();
    render(Summon, { props: { account: account({ freeRollReady: false, scrolls: 12 }), lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop } });
    expect(summonBtn().textContent!.replace(/\s+/g, " ").trim()).toBe("SUMMON 1");
  });

  it("shows the pity track and enables Summon when the free roll is ready", () => {
    const { container } = render(Summon, { props: { account: account(), lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop } });
    expect(screen.getByText("Legendary guaranteed in 18 pulls")).toBeTruthy();
    expect(container.querySelector(".pity .pnum")!.textContent).toBe("12/30");
    expect(shut(summonBtn())).toBe(false); // basic selected by default + free ready
  });

  it("disables Summon when the free roll isn't ready and no scrolls", () => {
    render(Summon, {
      props: {
        account: account({ freeRollReady: false, scrolls: 0 }),
        lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop,
      },
    });
    expect(shut(summonBtn())).toBe(true);
  });

  it("gates the Basic summon on a free roll or a scroll", async () => {
    const { unmount } = render(Summon, {
      props: {
        account: account({ freeRollReady: false, scrolls: 0 }),
        lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop,
      },
    });
    expect(shut(summonBtn())).toBe(true);
    unmount();
    render(Summon, {
      props: {
        account: account({ freeRollReady: false, scrolls: 3 }),
        lastPull: null, lastBatch: null, onSummon: noop, onSummonX10: noop,
      },
    });
    expect(shut(summonBtn())).toBe(false);
  });

  it("a Summon with no scrolls is locked with its reason, and its press pulls nothing", async () => {
    const pulls: unknown[] = [];
    render(Summon, {
      props: {
        account: account({ freeRollReady: false, scrolls: 0, premiumScrolls: 0 }),
        lastPull: null, lastBatch: null, onSummon: (...a: unknown[]) => pulls.push(a), onSummonX10: (...a: unknown[]) => pulls.push(a),
      },
    });
    expect(summonBtn().dataset.lockReason).toBe("No summon scrolls left");
    await fireEvent.click(summonBtn());
    const x10 = screen.getByRole("button", { name: /^SUMMON ×10/ }) as HTMLButtonElement;
    expect(x10.dataset.lockReason).toBe("Needs 10 summon scrolls (you have 0)");
    await fireEvent.click(x10);
    expect(pulls).toEqual([]);
  });

  it("renders the pull reveal window only once a NEW pull arrives", async () => {
    const pull: SummonResultView = {
      summonId: "s", free: true, premium: false, rarity: "legendary", heroId: "rogue",
      name: "Rogue", instanceId: "sm-0", pityBefore: 29, pityAfter: 0, pityForced: true,
    };
    // Mounting with a pull ALREADY on the props must NOT reveal: `lastPull`
    // lives in App.svelte and survives this screen closing, so re-opening the
    // platform would otherwise pop a long-finished pull's card every time.
    const { rerender } = render(Summon, {
      props: { account: account(), lastPull: pull, lastBatch: null, onSummon: noop, onSummonX10: noop },
    });
    expect(screen.queryByRole("dialog", { name: "Summon result" })).toBeNull();

    // A pull that ARRIVES while the screen is open does reveal. The result
    // window itself is now a real Phaser scene (SummonResultScene — see its
    // own header comment for why); jsdom has no WebGL, so its own no-WebGL
    // fallback renders (same convention as every other Phaser-wrapped screen
    // in this project, e.g. Battle's chest-reward scene).
    await rerender({ lastPull: { ...pull, summonId: "s2" } });
    expect(screen.getByRole("dialog", { name: "Summon result" })).toBeTruthy();
    await screen.findByText(/Preview needs WebGL/);
    await fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(screen.queryByRole("dialog", { name: "Summon result" })).toBeNull();
  });
});

/**
 * THE PULL IS PAID FOR BEFORE THE RITUAL PLAYS.
 *
 * Everything below guards the same rule: nothing about the animation may be
 * the thing that decides whether the player is shown what they bought. Both
 * failures were live ones — the ten scrolls were gone, the result window never
 * opened, and every summon button stayed disabled with no error anywhere.
 */
describe("a ritual that never finishes cannot cost the player the pull", () => {
  const read = async (...parts: string[]) => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    return readFileSync(resolve(process.cwd(), ...parts), "utf8");
  };

  it("hands over on a timer as well as on the scene's own event", async () => {
    // `onAnimDone` is the scene's to call. It is also called by a timer armed
    // when the ritual starts, because a scene that boots late, dies or never
    // reports leaves `animActive` true for good.
    const src = await read("src", "lib", "Summon.svelte");
    expect(src).toMatch(/RITUAL_SAFETY_MS/);
    // ARMED BY THE PULL, not merely defined somewhere: `startRitual` is what
    // sets `animActive`, so it is what owes the way back out of it.
    expect(src).toMatch(/animActive = true;\s*\n\s*pullRequest = \{[^\n]*\};\s*\n\s*armRitualSafety\(\);/);
    expect(src).toMatch(/setTimeout\([\s\S]*?onAnimDone\(\)/);
  });

  it("keeps the host's pull guard on STATE, so a late scene still fires it", async () => {
    // The guard reads `armed`, `scene` and `webglOk`. Svelte re-runs an effect
    // only for what it READS FROM STATE: as plain `let`s, a pull whose rarity
    // landed before the scene was assigned found the guard false and the later
    // assignment re-ran nothing — `fire` was never called and no ritual ever
    // reported finishing. A boot race, so it bites on a cold first visit,
    // which is exactly when a new account walks the tutorial into it.
    const src = await read("src", "lib", "summon", "SummonRitualHost.svelte");
    expect(src).toMatch(/let scene[^=]*=\s*\$state\.raw\(/);
    expect(src).toMatch(/let armed[^=]*=\s*\$state\.raw\(/);
    expect(src).toMatch(/let webglOk\s*=\s*\$state\(/);
    // ...and the guard still reads all three, or the above guards nothing.
    expect(src).toMatch(/if \(armed && r && !running && \(scene \|\| !webglOk\)\)/);
  });
});
