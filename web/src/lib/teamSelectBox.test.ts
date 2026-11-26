/**
 * The Arena's pick and the event's preview in the map's rectangle: `pcPickArea`'s insets, read by
 * ui/Stage.svelte, leave exactly pcMapRect, whatever the window; off the map in the village they
 * stay where they were. The team select's own box: Adventure.mapInVillage.test.ts.
 */
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import Stage from "./ui/Stage.svelte";
import BattlePrep from "./BattlePrep.svelte";
import { PC_ADVENTURE_INSETS, PC_WINDOW_INSETS, pcMapRect, pcPickArea } from "./pcLayout";
import { DESIGN_H, DESIGN_W } from "./equipment/shared.js";
import type { AccountView, DungeonView } from "./api";

describe("pcPickArea", () => {
  it.each([[1920, 1080], [1366, 768], [1280, 680], [2560, 1440]])("leaves the map's rectangle at %ix%i", (w, h) => {
    const a = pcPickArea({ mapInVillage: true, hud: true, adventure: false })!;
    expect({ left: a.left, top: a.top, width: w - a.left - a.right, height: h - a.top - a.bottom }).toEqual(pcMapRect(w, h));
    expect(pcPickArea({ mapInVillage: true, hud: true, adventure: true }), "from the Arena as from a window").toEqual(a);
  });
  it("off the map in the village, and with no HUD, as it was", () => {
    expect(pcPickArea({ mapInVillage: false, hud: true, adventure: true })).toBe(PC_ADVENTURE_INSETS);
    expect(pcPickArea({ mapInVillage: false, hud: true, adventure: false })).toBe(PC_WINDOW_INSETS);
    expect(pcPickArea({ mapInVillage: true, hud: false, adventure: false })).toBeNull();
  });
});

describe("a Stage in that area", () => {
  it("its layer starts at the rectangle's corner, and the window is fitted into the rectangle's middle", () => {
    const W = window.innerWidth, H = window.innerHeight;
    const rect = pcMapRect(W, H);
    const children = createRawSnippet(() => ({ render: () => "<i></i>" }));
    const { container } = render(Stage, { props: { area: pcPickArea({ mapInVillage: true, hud: true, adventure: false }), children } });
    const layer = container.querySelector(".ui-layer") as HTMLElement;
    expect([layer.style.left, layer.style.top]).toEqual([`${rect.left}px`, `${rect.top}px`]);
    const stage = container.querySelector(".ui-stage") as HTMLElement;
    expect([stage.style.left, stage.style.top]).toEqual([`${rect.width / 2}px`, `${rect.height / 2}px`]);
    expect(stage.style.transform).toContain(`scale(${Math.min(rect.width / DESIGN_W, rect.height / DESIGN_H)})`);
  });
});

describe("BattlePrep with no box: the phone and the PC off the map in the village", () => {
  const account = { activeTeam: [], heroes: [], energy: 6 } as unknown as AccountView;
  const dungeon = { id: "nelychbo-1", name: "Forest I", energyCost: 6, hardEnergyCost: 8, enemies: [] } as unknown as DungeonView;
  const noop = () => {};
  it("has no place of its own and no box for its windows", () => {
    const { container } = render(BattlePrep, { props: { account, dungeon, onStartBattle: noop, onToggleTeam: noop, onCancel: noop } });
    const veil = container.querySelector(".nlveil") as HTMLElement;
    expect(veil.classList.contains("inbox")).toBe(false);
    for (const p of ["left", "top", "width", "height", "--aw", "--ah", "--cx", "--cy"]) expect(veil.style.getPropertyValue(p), p).toBe("");
  });
});
