/**
 * What the Shop puts on its cards. These assertions are about the RULES the
 * scene encoded — which offers appear, what gates them, what a card is called —
 * not about the numbers a particular roll happened to produce.
 */
import { describe, it, expect } from "vitest";
import { dailyCards, premiumCards, countdownText, currencyIcon } from "./shopOffers";
import { dailyOfferRows } from "./data/dailyOffers.js";
import { rollDailyShelf } from "../../../../src/game/dailyShop";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { RARITY_COLOR } from "../equipment/shared.js";

describe("the daily rotation's cards", () => {
  it("shows the real roll, not a fixture — art, rarity and price come from it", () => {
    // Fed the shop's OWN roll (the server's, named here): a card that matched a hand-written list would
    // pass just as happily if the two ever diverged.
    const offers = dailyOfferRows(rollDailyShelf("cards", DEFAULT_CONFIG, { count: 3 }));
    const cards = dailyCards(offers);
    expect(cards).toHaveLength(3);
    cards.forEach((c, i) => {
      const o = offers[i] as Record<string, unknown>;
      expect(c.name).toBe(o.name);
      expect(c.price).toBe(o.price);
      // Every Daily Shop price is Gold: the server's offer names no currency.
      expect(o).not.toHaveProperty("currency");
      expect(c.currency).toBe("gold");
      expect(c.tileRarity).toBe(o.rarity);
      // The icon is a PATH now, not a Phaser texture key — that is the one
      // thing the DOM window needed changed.
      expect(c.iconUrl).toBe(`/items/${o.itemId}.png`);
      expect(c.iconUrl).not.toContain("item:");
    });
  });

  it("puts the rarity under the name, in that rarity's own colour", () => {
    const card = dailyCards([{ id: "d1", itemId: "x", name: "Thing", rarity: "epic", price: 10 }])[0];
    expect(card.sub).toBe("EPIC");
    expect(card.subColor).toBe(RARITY_COLOR.epic);
  });

  it("carries the source row through, so the detail panel has stats to show", () => {
    const offer = { id: "d1", itemId: "x", name: "Thing", rarity: "rare", price: 5, slot: "helm" };
    expect(dailyCards([offer])[0].raw).toBe(offer);
  });
});

describe("PREMIUM is the goods shop's catalog, in Gold, and says why a card cannot be bought", () => {
  const item = { item: "premiumScroll", describe: "+1 premium scroll", price: 4000, available: true };

  it("names the goods from the shared table", () => {
    const cards = premiumCards({
      catalog: { items: [item, { item: "autoplayUnlock", describe: "auto", price: 40000, available: true }] },
      devTools: false,
    });
    expect(cards.map((c) => c.name)).toEqual(["Premium Scroll", "Auto-play"]);
  });

  it("sells the Energy Refill, the Premium Scroll and Auto-play, in that order, whatever else the catalog lists", () => {
    const cards = premiumCards({
      catalog: {
        items: [
          { item: "autoplayUnlock", describe: "auto", price: 9, available: true },
          item,
          { item: "somethingElse", describe: "?", price: 1, available: true },
          { item: "energyRefill", describe: "+60 energy", price: 10, available: true },
        ],
      },
      devTools: false,
    });
    expect(cards.map((c) => `${c.kind}:${c.id}`)).toEqual(["catalog:energyRefill", "catalog:premiumScroll", "catalog:autoplayUnlock"]);
    // The card's own words and picture, not the server's `describe` and not the gift box.
    expect(cards.map((c) => c.sub)).toEqual(["+60 energy", "Rarer heroes heed its call", "Unlocked permanently"]);
    expect(cards.map((c) => c.iconUrl)).toEqual(["/hud/energy.png", "/summon/scroll-premium.png", "/shop/autoplay.png?v=2"]);
  });

  it("prices every goods card in Gold, with the Gold icon, at the server's price", () => {
    const card = premiumCards({ catalog: { items: [{ ...item, price: 4_017 }] }, devTools: false })[0]!;
    expect(card.currency).toBe("gold");
    expect(card.price).toBe(4_017);
    expect(currencyIcon(card.currency)).toBe("gold"); // /hud/gold.png
  });

  it("puts Auto-play on the shelf ONCE, with one Gold price", () => {
    const cards = premiumCards({
      catalog: { items: [{ item: "autoplayUnlock", describe: "auto", price: 40_017, available: true }] },
      devTools: false,
    });
    expect(cards.filter((c) => c.id === "autoplayUnlock")).toHaveLength(1);
    const card = cards[0]!;
    expect(card.kind).toBe("catalog");
    expect(card.price).toBe(40_017);
    expect(card.currency).toBe("gold");
    expect(card).not.toHaveProperty("goldRoute");
  });

  it("a card the server offers is buyable", () => {
    const card = premiumCards({ catalog: { items: [item] }, devTools: false })[0]!;
    expect(card.soldOut).toBe(false);
  });

  it("closes a card the server does not offer, with the server's own reason", () => {
    for (const label of ["OWNED", "LEVEL 5", "SOLD OUT TODAY"]) {
      const card = premiumCards({ catalog: { items: [{ ...item, available: false, unavailableLabel: label }] }, devTools: false })[0]!;
      expect(card.soldOut).toBe(true);
      expect(card.soldOutLabel).toBe(label);
    }
    const plain = premiumCards({ catalog: { items: [{ ...item, available: false }] }, devTools: false })[0]!;
    expect(plain.soldOutLabel).toBe("SOLD OUT");
  });

  it("shows the two test-grant cards only with dev tools on", () => {
    const off = premiumCards({ catalog: { items: [item] }, devTools: false });
    const on = premiumCards({ catalog: { items: [item] }, devTools: true });
    expect(off.some((c) => c.kind === "dev")).toBe(false);
    expect(on.filter((c) => c.kind === "dev").map((c) => c.id)).toEqual(["dev-currency", "dev-gear"]);
    expect(on.find((c) => c.id === "dev-currency")!.sub).not.toMatch(/gem/i);
  });
});

describe("the currency icon", () => {
  it("maps the DATA word to its own asset", () => {
    expect(currencyIcon("gold")).toBe("gold");
    expect(currencyIcon("energy")).toBe("energy");
    expect(currencyIcon(null)).toBe("gold");
  });
});

describe("the countdown", () => {
  it("reads HH : MM : SS, zero-padded", () => {
    expect(countdownText((5 * 3600 + 9 * 60 + 3) * 1000)).toBe("05 : 09 : 03");
  });

  it("never runs negative once the rotation is due", () => {
    expect(countdownText(-1)).toBe("00 : 00 : 00");
  });
});
