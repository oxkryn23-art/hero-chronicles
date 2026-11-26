/**
 * The PC village HUD stays beside the windows it opens (pcLayout.ts,
 * pcHudBeside) - the Heroes window in the tutorial - so its button for the
 * screen ALREADY open is still on screen, where on the phone that screen
 * covers it. The tutorial must not point at it: when the menu still stood over
 * Adventure, a press opened Adventure again over itself, its map rebooted, and
 * the pointer went straight back to the button (2026-10-19, `pick-region`).
 */
import { render } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { TutTargetParam } from "./tutorial/targets";

const live = vi.hoisted(() => new Map<HTMLElement, unknown>());
vi.mock("./tutorial/targets", async (importOriginal) => {
  const real = await importOriginal<typeof import("./tutorial/targets")>();
  return {
    ...real,
    tutTarget: (node: HTMLElement, param: TutTargetParam) => {
      live.set(node, param);
      const action = real.tutTarget(node, param);
      return {
        update(next: TutTargetParam) { live.set(node, next); action.update(next); },
        destroy() { live.delete(node); action.destroy(); },
      };
    },
  };
});

import PcHud from "./PcHud.svelte";
import type { AccountView } from "./api";

const account = {
  id: "demo", name: "Player", gold: 0, energy: 60, energyCap: 120, playerLevel: 1, heroes: [],
  notifications: { unread: 0, items: [] }, badges: { quests: 0, friends: 0, guild: 0 },
} as unknown as AccountView;

/** Whether the HUD's `nav-<tab>` is a ready target. */
function navReady(tab: string): boolean | null {
  for (const param of live.values()) {
    const t = param as { id: string; ready?: boolean } | string | null;
    if (t && typeof t === "object" && t.id === `nav-${tab}`) return t.ready ?? true;
    if (t === `nav-${tab}`) return true;
  }
  return null;
}

describe("the PC village HUD's tutorial targets", () => {
  it("every menu button is a target in the village", () => {
    live.clear();
    render(PcHud, { props: { account, activeTab: null, onNav: () => {}, onClose: () => {} } });
    for (const tab of ["dungeons", "character", "shop"]) expect(navReady(tab), tab).toBe(true);
  });

  it("but never the button of the screen that is open", () => {
    live.clear();
    render(PcHud, { props: { account, activeTab: "character", onNav: () => {}, onClose: () => {} } });
    expect(navReady("character")).toBe(false);
    expect(navReady("shop")).toBe(true);
  });

  it("nav-dungeons is the tapestry, and only while the village is what it stands over", () => {
    live.clear();
    const { container } = render(PcHud, { props: { account, activeTab: null, onNav: () => {}, onClose: () => {} } });
    const nodes = [...live.entries()].filter(([, p]) => (p as { id?: string } | null)?.id === "nav-dungeons").map(([n]) => n);
    expect(nodes).toEqual([container.querySelector(".tapestry")]);

    // inert scenery under a window, and sliding away over the map
    live.clear();
    render(PcHud, { props: { account, activeTab: "character", onNav: () => {}, onClose: () => {} } });
    expect(navReady("dungeons")).toBe(false);
    live.clear();
    render(PcHud, { props: { account, activeTab: "dungeons", over: true, mapView: true, onNav: () => {}, onClose: () => {} } });
    expect(navReady("dungeons")).toBe(false);
  });
});
