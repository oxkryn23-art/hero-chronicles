import { render, fireEvent, screen } from "@testing-library/svelte";
import { describe, it, expect } from "vitest";
import UnitStats from "./UnitStats.svelte";
import { elementIcon } from "./equipment/equipmentAssets";

describe("UnitStats", () => {
  it("shows stats + skills and OK closes it", async () => {
    let closed = 0;
    render(UnitStats, {
      props: {
        heroId: "knight", name: "Knight", element: "water", maxLevel: 20,
        stats: { hp: 12000, atk: 800, def: 600, spd: 95, critRate: 15, critDmg: 60, acc: 0, res: 15 },
        skills: [{ id: "a", name: "Slash" }, { id: "b", name: "Guard" }],
        onClose: () => closed++,
      },
    });
    expect(screen.getByText("Knight")).toBeTruthy();
    expect(screen.getByText("12000")).toBeTruthy(); // HP
    expect(screen.getByText("95")).toBeTruthy(); // SPD
    await fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(closed).toBe(1);
  });

  it("offers an add/remove-team action only for owned heroes", () => {
    let toggled = 0;
    render(UnitStats, {
      props: { heroId: "knight", name: "Knight", stats: null, skills: [], inTeam: false, onTeam: () => toggled++, onClose: () => {} },
    });
    expect(screen.getByRole("button", { name: /Add to team/ })).toBeTruthy();
  });
  it("opens a skill's window on hover or press, closes it when the pointer leaves or a press lands elsewhere", async () => {
    const { container } = render(UnitStats, {
      props: {
        heroId: "knight", name: "Knight", stats: null, onClose: () => {},
        skills: [{ id: "a", name: "Slash" }, { id: "b", name: "Guard" }],
      },
    });
    const slots = [...container.querySelectorAll(".slot.has")] as HTMLElement[];
    const open = () => container.querySelector(".sipop [role=tooltip]")?.getAttribute("aria-label") ?? null;
    // hover opens, leaving closes
    await fireEvent.pointerEnter(slots[0]!);
    expect(open()).toBe("Slash details");
    await fireEvent.pointerLeave(slots[0]!);
    expect(open()).toBeNull();
    // a press opens it, a press on the same skill keeps it, a press elsewhere closes it
    await fireEvent.click(slots[1]!);
    expect(open()).toBe("Guard details");
    await fireEvent.pointerDown(slots[1]!);
    expect(open()).toBe("Guard details");
    await fireEvent.pointerDown(container.querySelector(".stats")!);
    expect(open()).toBeNull();
    // and it has no Close button to press
    await fireEvent.click(slots[0]!);
    expect(container.querySelector(".sipop button")).toBeNull();
  });

  it("labels the class as Class and puts the element icon after the name, once", () => {
    const { container } = render(UnitStats, {
      props: { heroId: "bonegolem", name: "Bone Golem", element: "earth", heroClass: "warrior", stats: null, skills: [], onClose: () => {} },
    });
    const keys = [...container.querySelectorAll(".k")].map((k) => k.textContent);
    expect(keys).toContain("Class");
    expect(keys).not.toContain("Type");
    // earth has a medallion; light and dark have none (equipmentAssets.ts)
    const icons = container.querySelectorAll(`img[src="${elementIcon("earth")}"]`);
    expect(icons).toHaveLength(1);
    // the name first, the icon after it, in the one box the name is centred by
    const title = container.querySelector(".title")!;
    expect(title.nextElementSibling).toBe(icons[0]);
  });
});
