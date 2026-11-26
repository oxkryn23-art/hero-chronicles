import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import PcHud from "./PcHud.svelte";
import type { AccountView } from "./api";

const account = { name: "Tester", playerLevel: 3, playerXp: 0, playerXpPerLevel: 100, playerMaxLevel: 50, energy: 10, energyCap: 60, gold: 5, badges: {}, unlockedRegions: [] } as unknown as AccountView;
const hud = (props: Record<string, unknown>) => {
  const onNav = vi.fn(), onVillage = vi.fn();
  const r = render(PcHud, { props: { account, onNav, onClose: () => {}, onVillage, quests: [], ...props } });
  return { ...r, onNav, onVillage };
};

describe("the PC HUD around a fight in the box", () => {
  it("shows the whole menu, even over the Adventure the fight was started from", () => {
    const off = hud({ activeTab: "dungeons" });
    expect(off.container.querySelector(".pcnav")).toBeNull(); // Adventure keeps the top bar alone
    off.unmount();
    const on = hud({ activeTab: "dungeons", battle: true });
    expect(on.container.querySelector(".pcnav")).not.toBeNull();
  });

  it("hands every press to App, which asks: the rows and the Village row", async () => {
    const { onNav, onVillage } = hud({ activeTab: "dungeons", battle: true });
    await fireEvent.click(screen.getByRole("button", { name: "Quests" }));
    expect(onNav).toHaveBeenCalledWith("quests");
    await fireEvent.click(screen.getByRole("button", { name: "Village" }));
    expect(onVillage).toHaveBeenCalledTimes(1);
  });

  it("its top bar only informs", async () => {
    const { onNav } = hud({ battle: true });
    const profile = screen.getByRole("button", { name: "Profile" }) as HTMLButtonElement;
    expect(profile.disabled).toBe(true);
    await fireEvent.click(profile);
    expect(onNav).not.toHaveBeenCalled();
    expect(screen.getByText("10 / 60")).toBeTruthy();
  });

  it("drops the village's own pieces, live or as scenery", () => {
    for (const activeTab of [null, "quests"]) {
      const { container, unmount } = hud({ activeTab, battle: true });
      expect(container.querySelector(".pcadv")).toBeNull();
      expect(container.querySelector(".trackat")).toBeNull();
      expect(container.querySelector(".pcscenery")).toBeNull();
      unmount();
    }
    const { container } = hud({ activeTab: null });
    expect(container.querySelector(".pcadv")).not.toBeNull();
  });

  it("marks no row as the open screen", () => {
    const { container } = hud({ activeTab: "quests", battle: true });
    expect(container.querySelector(".item.active")).toBeNull();
  });
});
