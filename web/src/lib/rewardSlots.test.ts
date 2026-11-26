/**
 * AN EMPTY REWARD SLOT LOOKS EMPTY, NOT BROKEN.
 *
 * The victory panel always shows four drop slots. A run that drops one item
 * fills one and leaves three — and those three used to be the frame art over
 * NOTHING, so the live battle scene behind the panel showed through the middle
 * of each one. That reads as a rendering fault rather than as "nothing dropped
 * here", which is a perfectly ordinary outcome.
 *
 * Rendered, not read out of the file: whether a slot has a fill, a glow and an
 * icon is exactly what a reader can get wrong, and the component is small
 * enough to mount for real (Auth.test.ts sets the pattern). The canvas glow
 * needs a 2d context jsdom does not have, so the assertions are about which
 * ELEMENTS exist per slot — which is the thing that changed.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { tick } from "svelte";
import { beforeAll, describe, expect, it } from "vitest";
import ChestReward from "./ChestReward.svelte";

// The rarity-glow action paints into a canvas; jsdom hands back null for
// getContext("2d"), which would throw inside the action. Same stub the Phaser
// scene tests install, for the same reason.
//
// ONLY "2d". Answering every context type would hand the chest scene a
// WebGL-shaped object that is not one — it would skip its own no-WebGL branch,
// throw deeper in, and never offer the fallback button this file opens the
// chest with. Null for webgl is both the truth here and the path we want.
beforeAll(() => {
  if (typeof HTMLCanvasElement === "undefined") return;
  const proto = HTMLCanvasElement.prototype as unknown as { __rewardStub?: boolean; getContext: unknown };
  if (proto.__rewardStub) return;
  const fake = {
    clearRect() {}, drawImage() {}, fillRect() {}, save() {}, restore() {},
    createRadialGradient: () => ({ addColorStop() {} }),
    set globalCompositeOperation(_v: string) {}, set fillStyle(_v: unknown) {},
  };
  proto.getContext = (type: string) => (type === "2d" ? fake : null);
  proto.__rewardStub = true;
});

/**
 * Mount the panel and get past the chest splash, with `n` drops.
 *
 * `phase` is the component's own state, not a prop, so the only way in is the
 * way a player takes: open the chest. Without WebGL the Phaser scene reports
 * itself unavailable and the component offers a plain button over it — which
 * is the path this uses, rather than reaching into the component.
 */
type TestDrop = { src: string | null; label: string; glow: "neutral" };
async function slotsFrom(drops: TestDrop[]) {
  const { container } = render(ChestReward, {
    props: { drops, heroes: [], gold: 10, xp: 5, onContinue: () => {} },
  });
  const open = await screen.findByLabelText("Open chest", {}, { timeout: 4000 });
  await fireEvent.click(open);
  await tick();
  return [...container.querySelectorAll(".islot")];
}
/** `n` ordinary drops, each with real icon art. */
const slotsWith = (n: number) =>
  slotsFrom(Array.from({ length: n }, (_, i) => ({
    src: "/summon/scroll-basic.png", label: `drop ${i}`, glow: "neutral" as const,
  })));
/** A drop that arrives with no icon art at all (a material, before Battle's
 *  rewardDrops gave materials the stand-in; any future art-less drop). */
const MATERIAL: TestDrop = { src: null, label: "upgradeq1 x1", glow: "neutral" };

describe("the four slots", () => {
  it("are always four, however little dropped", async () => {
    for (const n of [0, 1, 2, 4]) expect(await slotsWith(n), `${n} drops`).toHaveLength(4);
  });

  it("gives a filled slot its icon and its glow, and no neutral fill", async () => {
    const [first] = await slotsWith(1);
    expect(first!.classList.contains("full")).toBe(true);
    expect(first!.querySelector(".iart")).not.toBeNull();
    expect(first!.querySelector(".iglow")).not.toBeNull();
    expect(first!.querySelector(".ifill"), "a full slot must not get the empty fill").toBeNull();
  });

  it("gives an empty slot the neutral fill, and NO glow or icon", async () => {
    // The glow is what says "you got something". An empty slot must not have
    // one, or it reads as a drop whose art failed to load.
    const empties = (await slotsWith(1)).slice(1);
    expect(empties).toHaveLength(3);
    for (const [i, slot] of empties.entries()) {
      expect(slot.classList.contains("full"), `slot ${i + 1}`).toBe(false);
      expect(slot.querySelector(".ifill"), `slot ${i + 1} fill`).not.toBeNull();
      expect(slot.querySelector(".iglow"), `slot ${i + 1} glow`).toBeNull();
      expect(slot.querySelector(".iart"), `slot ${i + 1} icon`).toBeNull();
    }
  });

  it("still frames every slot, full or empty", async () => {
    // The frame was already unconditional and must stay so — the fill goes
    // UNDER it, it does not replace it.
    for (const slot of await slotsWith(1)) expect(slot.querySelector(".iframe")).not.toBeNull();
  });

  it("fills nothing when all four dropped", async () => {
    const slots = await slotsWith(4);
    expect(slots.filter((s) => s.querySelector(".ifill"))).toHaveLength(0);
    expect(slots.filter((s) => s.querySelector(".iart"))).toHaveLength(4);
  });

  it("fills all four when nothing dropped", async () => {
    const slots = await slotsWith(0);
    expect(slots.filter((s) => s.querySelector(".ifill"))).toHaveLength(4);
    expect(slots.filter((s) => s.querySelector(".iglow"))).toHaveLength(0);
  });
});

describe("what the fill looks like", () => {
  const css = (() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const { resolve } = require("node:path") as typeof import("node:path");
    return readFileSync(resolve(process.cwd(), "src", "lib", "ChestReward.svelte"), "utf8");
  })();

  it("covers the same shape a full slot covers", () => {
    // inset 0, like .iart — so an empty slot is the same square, not a smaller
    // patch floating inside the frame.
    expect(css).toMatch(/\.ifill \{[^}]*position: absolute[^}]*inset: 0/);
  });

  it("is a flat muted colour, with no glow of its own", () => {
    const rule = css.slice(css.indexOf(".ifill {"), css.indexOf("}", css.indexOf(".ifill {")));
    expect(rule).toMatch(/background:\s*#[0-9a-f]{6}/i);
    expect(rule).not.toMatch(/gradient|box-shadow|filter|animation/i);
  });
});

describe("a drop with no icon art", () => {
  // Materials: there is no material art. They used to show their glow and
  // label over the neutral fill - a slot with a glow and nothing in it, which
  // the developer read as broken (2026-10-03). A slot is an empty frame or an
  // item WITH an icon, so an art-less drop gets the stand-in icon
  // (itemIcons.ts, MATERIAL_ICON_PLACEHOLDER) and no fill.
  it("shows the stand-in icon with its glow and label, and is not an empty slot", async () => {
    const [slot] = await slotsFrom([MATERIAL]);
    expect(slot!.classList.contains("full"), "still a drop").toBe(true);
    expect(slot!.querySelector(".iglow"), "glow stays").not.toBeNull();
    expect(slot!.querySelector("span")?.textContent, "label stays").toBe("upgradeq1 x1");
    expect(slot!.querySelector(".iart")?.getAttribute("src"), "the stand-in icon").toBe("/items/placeholder-material.png");
    expect(slot!.querySelector(".ifill"), "the empty-slot fill is for empty slots").toBeNull();
  });

  it("does not touch a drop that HAS art", async () => {
    const [withArt, withoutArt] = await slotsFrom([
      { src: "/summon/scroll-basic.png", label: "rare boots", glow: "neutral" },
      MATERIAL,
    ]);
    expect(withArt!.querySelector(".iart")?.getAttribute("src")).toBe("/summon/scroll-basic.png");
    expect(withoutArt!.querySelector(".iart")?.getAttribute("src")).toBe("/items/placeholder-material.png");
  });
});
