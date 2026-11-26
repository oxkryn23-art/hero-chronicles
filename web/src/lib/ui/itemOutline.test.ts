/**
 * Every item slot draws a gear piece's rarity hairline around its icon,
 * always - not only the item panel that opens on a hover (the developer,
 * 2026-10-12) - and a slot of something without a rarity draws none.
 */
import { render } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import ItemTile from "./ItemTile.svelte";
import { OUTLINE_PX, RARITY_COLOR, rarityOutline } from "../rarityGlow";

const iconOf = (c: HTMLElement) => c.querySelector(".ui-icon") as HTMLImageElement;

describe("the item slot's rarity outline", () => {
  it("is on a gear slot without any pointer near it, in the rarity's own colour", () => {
    const { container } = render(ItemTile, { props: { x: 0, y: 0, size: 120, rarity: "epic", iconUrl: "/items/x.png" } });
    const f = iconOf(container).style.filter;
    // jsdom keeps the hex as written; the colour can only have come from the table
    expect(f).toContain(RARITY_COLOR.epic);
    expect(f.match(/drop-shadow/g)).toHaveLength(4);
  });

  it("is not on a slot of something without a rarity", () => {
    const { container } = render(ItemTile, { props: { x: 0, y: 0, size: 120, rarity: "neutral", iconUrl: "/items/x.png" } });
    expect(iconOf(container).style.filter).toBe("");
  });

  it("is thinner than the one pixel the item panel drew before", () => {
    expect(OUTLINE_PX).toBeLessThan(1);
    expect(rarityOutline("rare")).toContain(`${OUTLINE_PX}px 0 0 ${RARITY_COLOR.rare}`);
  });
});
