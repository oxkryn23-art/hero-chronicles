/**
 * The ADVENTURE tapestry of the PC village (AdventureTapestry.svelte): the
 * world-map strip shows in colour exactly the regions the account has
 * unlocked, names their plaques, and says "Locked" on the rest; its baked
 * layers (tools/hud_tapestry/bake_map.py) are on disk for every region the
 * manifest lists; PcHud hands it the account's own unlocks.
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import AdventureTapestry from "./AdventureTapestry.svelte";
import PcHud from "./PcHud.svelte";
import strip from "./adventureTapestry.json";
import { installPcLayout, PC_QUERY } from "./pcLayout";
import type { AccountView } from "./api";

const PUBLIC = resolve(process.cwd(), process.cwd().endsWith("web") ? "public" : "web/public");
const layersOf = (c: HTMLElement) =>
  [...c.querySelectorAll<HTMLElement>(".land.open")].map((e) => /open-([a-z]+)\.webp/.exec(e.style.backgroundImage)?.[1]).sort();
const plaque = (c: HTMLElement, text: string) => [...c.querySelectorAll(".plq")].filter((p) => p.textContent?.trim() === text).length;

describe("the ADVENTURE tapestry", () => {
  it("colours exactly the unlocked regions and names their plaques", () => {
    const { container } = render(AdventureTapestry, { props: { unlocked: ["nelychbo", "arena"], onOpen: () => {} } });
    expect(layersOf(container)).toEqual(["arena", "nelychbo"]);
    expect(plaque(container, "NELYCHBO")).toBe(1);
    expect(plaque(container, "ARENA")).toBe(1);
    expect(plaque(container, "Locked"), "Dragonscar's plaque").toBe(1);
    expect(container.querySelector(".sub")?.textContent).toBe("2 lands open");
  });

  it("with nothing unlocked shows no land in colour and every plaque locked", () => {
    const { container } = render(AdventureTapestry, { props: { unlocked: [], onOpen: () => {} } });
    expect(layersOf(container)).toEqual([]);
    expect(plaque(container, "Locked")).toBe(3);
    expect(container.querySelector(".sub")?.textContent).toBe("The world awaits");
  });

  it("counts an open region off the strip too, and draws no layer for it", () => {
    const { container } = render(AdventureTapestry, { props: { unlocked: ["nelychbo", "hellvorge"], onOpen: () => {} } });
    expect(layersOf(container)).toEqual(["nelychbo"]);
    expect(container.querySelector(".sub")?.textContent).toBe("2 lands open");
  });

  it("is one button that opens Adventure", async () => {
    const onOpen = vi.fn();
    const { getByRole } = render(AdventureTapestry, { props: { unlocked: [], onOpen } });
    await fireEvent.click(getByRole("button", { name: "Adventure" }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("has a baked layer on disk for every region the manifest lists, and the strip itself", () => {
    expect(strip.layers).toEqual(expect.arrayContaining(["nelychbo", "arena", "dragonscar"]));
    for (const id of strip.layers) expect(existsSync(resolve(PUBLIC, `hud/tapestry/open-${id}.webp`)), id).toBe(true);
    expect(existsSync(resolve(PUBLIC, "hud/tapestry/map.jpg"))).toBe(true);
  });

  it("scales down to a window shorter than its 960 px", () => {
    window.innerHeight = 768;
    const { container } = render(AdventureTapestry, { props: { unlocked: [], onOpen: () => {} } });
    expect(container.querySelector<HTMLElement>(".tapestry")!.style.getPropertyValue("--s")).toBe(String((768 - 92 - 28) / 960));
    window.innerHeight = 1080;
  });
});

describe("PcHud and the tapestry", () => {
  let stop: () => void = () => {};
  afterEach(() => stop());
  it("hands it the account's own unlocked regions", () => {
    const mq = { matches: true, addEventListener() {}, removeEventListener() {} };
    stop = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
    const account = {
      id: "demo", name: "P", gold: 0, energy: 4, energyCap: 120, playerLevel: 1, guild: null, playerXp: 0, playerXpPerLevel: 200,
      badges: { quests: 0, friends: 0, guild: 0 }, tutorial: { active: false, current: null }, unlockedRegions: ["dragonscar"],
    } as unknown as AccountView;
    const { container } = render(PcHud, { props: { account, onNav: () => {}, onClose: () => {} } });
    expect(layersOf(container)).toEqual(["dragonscar"]);
  });
});
