import { describe, it, expect } from "vitest";
import { favoritesFirst } from "./favoritesFirst";

const h = (id: string, favorite?: boolean) => ({ id, favorite });
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe("favoritesFirst", () => {
  it("puts favourites leftmost, each group in the account's own order", () => {
    const roster = [h("a"), h("b", true), h("c"), h("d", true), h("e", false)];
    expect(ids(favoritesFirst(roster))).toEqual(["b", "d", "a", "c", "e"]);
  });

  it("leaves a roster without favourites exactly as it was, and never mutates it", () => {
    const roster = [h("c"), h("a"), h("b")];
    expect(ids(favoritesFirst(roster))).toEqual(["c", "a", "b"]);
    const withFav = [h("a"), h("b", true)];
    favoritesFirst(withFav);
    expect(ids(withFav)).toEqual(["a", "b"]);
  });
});
