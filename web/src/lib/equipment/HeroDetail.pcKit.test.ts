/** The hero preview over the PC Collection takes the kit's look; off the PC layout it draws what it drew. */
import { render } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../ui/backdrop", () => ({ backdropUrl: () => "data:,", seamSlice: () => null }));
import HeroDetail from "./HeroDetail.svelte";
import { installPcLayout, PC_QUERY } from "../pcLayout";
import type { HeroEntry } from "./heroEntries";

let stop: () => void = () => {};
const pc = (on: boolean) => {
  stop();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stop = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => pc(false));
const hero = { name: "Firyet", rarity: "legendary", element: "fire", heroClass: "mage", maxSpells: 3, unlockedSpells: 1 } as unknown as HeroEntry;

describe("the hero preview", () => {
  it("is solid and in the kit's lines on the PC layout", () => {
    pc(true);
    const { container } = render(HeroDetail, { props: { hero, onClose() {} } });
    expect(container.querySelector(".pc-kit-solid .ui-kit-panel.ui-kit-fill")).not.toBeNull();
  });
  it("off the PC layout has none of it", () => {
    pc(false);
    const { container } = render(HeroDetail, { props: { hero, onClose() {} } });
    expect(container.querySelector(".pc-kit-solid, .ui-kit-panel")).toBeNull();
  });
});
