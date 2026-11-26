/**
 * A hero tile is its own stacking context: its level badge (z-index 1) stays
 * inside it. Without one, in Equipment the badges of the roster tiles the
 * comparison panel covers showed through it, over AUTO SELECT and CONFIRM
 * (2026-10-12). jsdom does not paint, so this holds the cause: the tile's
 * box carries a z-index of its own, the badge one inside it.
 */
import { render } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import HeroTile from "./HeroTile.svelte";

describe("a hero tile's level badge", () => {
  it("lives inside a tile that is its own stacking context", () => {
    const { container } = render(HeroTile, {
      props: { x: 0, y: 0, size: 130, hero: { name: "Bera", element: "fire" }, level: 20 },
    });
    const box = container.querySelector(".ui-box") as HTMLElement;
    const badge = container.querySelector(".lvt") as HTMLElement;
    expect(box.contains(badge)).toBe(true);
    expect(box.style.zIndex).toBe("0");
  });
});
