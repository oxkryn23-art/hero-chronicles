/** Summon, the one PC window not drawn in a Stage, stands in the same box and frame as the others (ui/pcKit.ts). */
import { render } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import Summon from "./Summon.svelte";
import { pcWindowBox } from "./ui/pcKit";
import type { AccountView } from "./api";

const account = { id: "demo", gold: 0, energy: 120, energyCap: 120, scrolls: 40, premiumScrolls: 40, playerLevel: 1, pity: 2, pityThreshold: 30, freeRollReady: false, freeRollInMs: 1000, heroes: [], activeTeam: ["a"] } as unknown as AccountView;
const summon = (pc: boolean) => render(Summon, { props: { account, lastPull: null, lastBatch: null, onSummon() {}, onSummonX10() {}, pc } }).container.querySelector<HTMLElement>(".swrap")!;

describe("Summon on the PC layout", () => {
  it("has the kit's frame, corners and the box a full window stands in", () => {
    const w = summon(true);
    expect(w.classList.contains("pc-win-frame")).toBe(true);
    expect(w.querySelectorAll(".pc-win-corner")).toHaveLength(4);
    const box = pcWindowBox(innerWidth, innerHeight);
    expect(w.style.getPropertyValue("--u")).toBe(String(box.scale));
    expect(w.style.left || w.getAttribute("style")).toContain(`${box.left}px`);
  });
  it("off the PC layout has none of it", () => {
    const w = summon(false);
    expect(w.classList.contains("pc-win-frame")).toBe(false);
    expect(w.querySelectorAll(".pc-win-corner")).toHaveLength(0);
    expect(w.style.getPropertyValue("--u")).toBe("");
  });
});
