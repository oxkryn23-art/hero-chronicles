/**
 * The HUD draws the tip about its speed row and AUTO itself, on HUD_Z.tip -
 * above its own buttons, where the stage could not put it (2026-10-10). In
 * jsdom the HUD has no WebGL and measures no row, so the tip keeps its old
 * bottom-left spot; where it goes over a measured row is rowTipAnchor's test.
 */
import { render, screen } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import CombatHudScene from "./CombatHudScene.svelte";
import { HUD_Z } from "./hudLayers";

describe("CombatHudScene's rowTip", () => {
  it("shows the text on the tip layer, above the HUD's buttons", () => {
    render(CombatHudScene, { props: { rowTip: "Autoplay not unlocked" } });
    const tip = screen.getByText("Autoplay not unlocked");
    expect(tip.classList.contains("rowtip")).toBe(true);
    expect(Number(tip.style.zIndex)).toBe(HUD_Z.tip);
    expect(Number(tip.style.zIndex)).toBeGreaterThan(HUD_Z.hotzone);
  });

  it("is not there without one", () => {
    render(CombatHudScene, { props: {} });
    expect(document.querySelector(".rowtip")).toBeNull();
  });
});
