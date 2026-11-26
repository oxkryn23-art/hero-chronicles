/**
 * Until a hero's avatar file has LOADED its tile is PENDING: a dark tile with a
 * spinner - not the element's coloured disc it showed until 2026-10-02 (the
 * developer: "weird circles instead of avatars"), not the old portrait (a hero with
 * an avatar has none since 2026-09-30), not the monogram letter, and never its
 * base's picture. The avatar is a baked file since 2026-10-02 (bakedArt.ts):
 * its url is known at once, the pixels are not.
 */
import { describe, it, expect, vi } from "vitest";
import { render, fireEvent } from "@testing-library/svelte";
import HeroTile from "./HeroTile.svelte";
import { portraitOf, avatarOf, avatarMaskOf } from "../heroArt";

const firekik = {
  name: "Firekik", element: "fire", heroId: "feekfire",
  portraitUrl: portraitOf("feekfire"),
  avatarUrl: avatarOf("feekfire"), avatarMaskUrl: avatarMaskOf("feekfire"),
};

describe("a hero tile whose avatar has not loaded yet", () => {
  it("shows a spinner over its own baked file - no aura disc, no portrait, no letter", () => {
    expect(firekik.portraitUrl).toBeNull();
    const { container } = render(HeroTile, { props: { x: 0, y: 0, size: 128, hero: firekik } });
    expect(container.querySelector(".ui-herotile-pending .ui-herotile-spinner")).not.toBeNull();
    const img = container.querySelector("img.ui-herotile-avatar") as HTMLImageElement;
    // ORIGIN: the variant's OWN file, not its base's head (avatarOf is feekin's)
    expect(img.getAttribute("src")).toMatch(/^\/heroes\/baked\/avatars\/feekfire\/128-slot\.png\?v=/);
    expect(img.style.visibility).toBe("hidden");
    expect(container.querySelector(".ui-herotile-aura")).toBeNull();
    expect(container.querySelector(".ui-herotile-mask")).toBeNull();
    expect(container.querySelector(".ui-herotile-glyph")).toBeNull();
  });

  it("drops the spinner and shows the avatar once the file is in", async () => {
    const { container } = render(HeroTile, { props: { x: 0, y: 0, size: 128, hero: firekik } });
    const img = container.querySelector("img.ui-herotile-avatar") as HTMLImageElement;
    await fireEvent.load(img);
    expect(container.querySelector(".ui-herotile-pending")).toBeNull();
    expect(img.style.visibility).toBe("visible");
  });

  it("a file that fails stays a spinner and says so - it never falls back to another picture", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(HeroTile, { props: { x: 0, y: 0, size: 128, hero: firekik } });
    await fireEvent.error(container.querySelector("img.ui-herotile-avatar")!);
    expect(container.querySelector(".ui-herotile-pending .ui-herotile-spinner")).not.toBeNull();
    expect(container.querySelector(".ui-herotile-mask")).toBeNull();
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it("a size nobody baked is an error and a spinner, not a guess", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(HeroTile, { props: { x: 0, y: 0, size: 97, hero: firekik } });
    expect(container.querySelector("img.ui-herotile-avatar")).toBeNull();
    expect(container.querySelector(".ui-herotile-pending")).not.toBeNull();
    expect(err.mock.calls.some((c) => String(c[0]).includes("97-slot"))).toBe(true);
    err.mockRestore();
  });

  it("a hero with no avatar art keeps its aura and gets no spinner", () => {
    const { container } = render(HeroTile, { props: { x: 0, y: 0, size: 72, hero: { name: "Imp", element: "fire", portraitUrl: "/x.png" } } });
    expect(container.querySelector(".ui-herotile-aura")).not.toBeNull();
    expect(container.querySelector(".ui-herotile-pending")).toBeNull();
  });

  it("a tile with no art at all still gets its letter", () => {
    const { container } = render(HeroTile, { props: { x: 0, y: 0, size: 72, hero: { name: "Nobody", element: null } } });
    expect(container.querySelector(".ui-herotile-glyph")?.textContent).toBe("N");
  });
});
