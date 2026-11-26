/** The shared item-detail panel: every line is the piece's own data, a
 * required level the hero lacks reads red, SELL shows its return under the
 * button, and a sold-out offer cannot be bought. */

import { render, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi } from "vitest";
import ItemInfo from "./ItemInfo.svelte";
import type { ItemInfoRequest } from "./itemInfo";
import { clearTargets, probeTarget } from "./tutorial/targets";

const canvas = document.createElement("canvas");
function req(over: Partial<ItemInfoRequest> = {}): ItemInfoRequest {
  return {
    owner: "test",
    gear: {
      slot: "weapon", rarity: "epic", class: "mage", requiredLevel: 12, itemId: null, baseDamage: 147,
      substats: [{ stat: "atk", percent: true, value: 23 }, { stat: "spd", percent: false, value: 9 }],
    },
    anchor: { canvas, x: 0, y: 0 },
    ...over,
  };
}
const text = (el: Element | null) => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
/** A label/value row as "label | value". */
const row = (el: Element) => [...el.querySelectorAll(".k, .v")].map(text).join(" | ");

describe("ItemInfo", () => {
  it("takes the PC kit's look beside the kit's windows, not a fight's reward", () => {
    const kit = (owner: string) => render(ItemInfo, { props: { request: req({ owner }) } }).container.querySelector(".iteminfo")!.classList.contains("kit");
    expect([kit("shop"), kit("pc-heroes"), kit("chest"), kit("test")]).toEqual([true, true, false, false]);
  });
  it("heads the panel with \"<Rarity>: <name>\" and no tag, then damage and each substat with its class label", () => {
    const { container } = render(ItemInfo, { props: { request: req() } });
    expect(text(container.querySelector(".name"))).toBe("Epic: Weapon");
    expect(container.querySelector(".chip")).toBeNull();
    const lines = [...container.querySelectorAll(".line")].map(row);
    expect(lines).toContain("Damage | 147");
    // A mage's "atk" is Intelligence — the label comes from the piece's class.
    expect(lines).toContain("Intelligence % | +23%");
    expect(lines).toContain("Speed | +9");
    expect(lines).toContain("Requires | Level 12 · Mage");
  });

  it("never says the rarity twice when the name already carries it", () => {
    const { container } = render(ItemInfo, { props: { request: req({ gear: { slot: "helmet", rarity: "mythical", name: "Mythical Hunter Helmet" } }) } });
    expect(text(container.querySelector(".name"))).toBe("Mythical: Hunter Helmet");
  });

  it("marks the required level red only when the hero is below it", () => {
    const low = render(ItemInfo, { props: { request: req({ heroLevel: 11 }) } });
    expect(low.container.querySelector(".req")?.classList.contains("unmet")).toBe(true);
    low.unmount();
    const ok = render(ItemInfo, { props: { request: req({ heroLevel: 12 }) } });
    expect(ok.container.querySelector(".req")?.classList.contains("unmet")).toBe(false);
  });

  it("names the class the server holds the piece to, and reads red for a hero of another class", () => {
    const mage = render(ItemInfo, { props: { request: req({ heroLevel: 12, heroClass: "mage" }) } });
    expect(mage.container.querySelector(".req")?.classList.contains("unmet")).toBe(false);
    mage.unmount();
    const hunter = render(ItemInfo, { props: { request: req({ heroLevel: 20, heroClass: "hunter" }) } });
    expect(row(hunter.container.querySelector(".req")!)).toBe("Requires | Level 12 · Mage");
    expect(hunter.container.querySelector(".req")?.classList.contains("unmet")).toBe(true);
    hunter.unmount();
    // a ring is anyone's (CLASSLESS_GEAR_SLOTS), whatever class it was rolled with: the level alone
    const ring = render(ItemInfo, { props: { request: req({ gear: { slot: "ring", rarity: "epic", class: "mage", requiredLevel: 5 }, heroLevel: 20, heroClass: "hunter" }) } });
    expect(row(ring.container.querySelector(".req")!)).toBe("Requires | Level 5");
    expect(ring.container.querySelector(".req")?.classList.contains("unmet")).toBe(false);
  });

  it("puts the sale amount under SELL and fires it", async () => {
    let sold = 0;
    const { container, getByText } = render(ItemInfo, { props: { request: req({ sell: { amount: 435, onClick: () => sold++ } }) } });
    const act = getByText("Sell").closest(".act");
    expect(text(act?.querySelector(".amount") ?? null)).toBe("+435");
    await fireEvent.click(getByText("Sell"));
    expect(sold).toBe(1);
    expect(container.querySelectorAll(".actions .btn").length).toBe(1);
  });

  it("a sold-out offer shows its label disabled, with no BUY", () => {
    const { getByText, queryByText } = render(ItemInfo, {
      props: { request: req({ buy: { price: 900, currency: "gold", soldOutLabel: "SOLD OUT", onClick: () => {} } }) },
    });
    expect((getByText("SOLD OUT") as HTMLButtonElement).disabled).toBe(true);
    expect(queryByText("Buy")).toBeNull();
  });

  it("goods sold by two routes get a BUY each, each with its own price and handler", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { container } = render(ItemInfo, {
      props: {
        request: req({
          buy: [
            { price: 25, currency: "gold", onClick: first },
            { price: 70000, currency: "gold", onClick: second },
          ],
        }),
      },
    });
    const acts = [...container.querySelectorAll(".act")];
    expect(acts.map((a) => text(a.querySelector(".amount")))).toEqual(["25", "70000"]);
    await fireEvent.click(acts[1]!.querySelector("button")!);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it("a preview never shows actions", () => {
    const { container } = render(ItemInfo, {
      props: { request: req({ sell: { amount: 1, onClick: () => {} }, actions: [{ label: "Equip", onClick: () => {} }] }), preview: true },
    });
    expect(container.querySelector(".actions")).toBeNull();
  });

  // The tutorial's equip step ends on this panel's Equip. On a piece above the
  // hero's level the server refuses it, so the pointer must never lead there.
  it("its Equip is a tutorial target only when the hero can wear the piece", () => {
    const equip = (heroLevel: number) => {
      const r = render(ItemInfo, {
        props: { request: req({ heroLevel, actions: [{ label: "Equip", primary: true, onClick: () => {} }] }) },
      });
      const btn = r.getByText("Equip");
      vi.spyOn(btn, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 100, 80, 30));
      const found = probeTarget("item-action", () => btn);
      r.unmount();
      clearTargets();
      return found;
    };
    expect(equip(11), "Equip pointed at for a level-12 piece on a level-11 hero").toBeNull();
    expect(equip(12)).not.toBeNull();
  });
  it("a disabled action cannot be pressed, and a refusal shows under the buttons", async () => {
    let pressed = 0;
    const { getByText, container } = render(ItemInfo, {
      props: { request: req({ actions: [{ label: "Equip", primary: true, disabled: true, onClick: () => pressed++ }], error: "Requires hero level 12" }) },
    });
    const equip = getByText("Equip") as HTMLButtonElement;
    expect(equip.disabled).toBe(true);
    await fireEvent.click(equip);
    expect(pressed).toBe(0);
    const err = container.querySelector(".err");
    expect(text(err)).toBe("Requires hero level 12");
    // under the actions, not inside them: it runs the panel's whole width
    expect(err?.parentElement).toBe(container.querySelector(".iteminfo"));
  });

  it("a preview never shows a refusal line", () => {
    const { container } = render(ItemInfo, { props: { request: req({ error: "Requires hero level 12" }), preview: true } });
    expect(container.querySelector(".err")).toBeNull();
  });
});
