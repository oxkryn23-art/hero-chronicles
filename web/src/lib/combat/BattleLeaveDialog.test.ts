import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import BattleLeaveDialog from "./BattleLeaveDialog.svelte";
import { DEFAULT_CONFIG } from "../../../../src/game/config";

const open = (kind: "forfeit" | "tutorial", pvp = false) => {
  const onYes = vi.fn(), onNo = vi.fn();
  render(BattleLeaveDialog, { props: { kind, pvp, onYes, onNo } });
  return { onYes, onNo };
};

describe("BattleLeaveDialog", () => {
  it("PvE: the forfeit's share, from the server's config", () => {
    const share = DEFAULT_CONFIG.forfeitShare as { goldFrac: number };
    const was = share.goldFrac;
    share.goldFrac = 0.37;
    try {
      open("forfeit");
      expect(screen.getByRole("alertdialog").textContent).toContain("37%");
    } finally { share.goldFrac = was; }
  });

  it("PvE today: 5 %", () => {
    open("forfeit");
    expect(screen.getByRole("alertdialog").textContent).toContain("Forfeit this battle?");
    expect(screen.getByRole("alertdialog").textContent).toContain("5%");
  });

  it("PvP: a loss, and no share", () => {
    open("forfeit", true);
    const t = screen.getByRole("alertdialog").textContent ?? "";
    expect(t).toContain("You lose this match.");
    expect(t).not.toContain("%");
  });

  it("Yes and No are the player's", async () => {
    const { onYes, onNo } = open("forfeit");
    await fireEvent.click(screen.getByRole("button", { name: "No" }));
    expect(onNo).toHaveBeenCalledTimes(1);
    expect(onYes).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByRole("button", { name: "Yes" }));
    expect(onYes).toHaveBeenCalledTimes(1);
  });

  it("the tutorial's: only a line and OK, nothing that forfeits", async () => {
    const { onYes, onNo } = open("tutorial");
    expect(screen.queryByRole("button", { name: "Yes" })).toBeNull();
    expect(screen.queryByText(/Forfeit/)).toBeNull();
    await fireEvent.click(screen.getByRole("button", { name: "OK" }));
    expect(onNo).toHaveBeenCalledTimes(1);
    expect(onYes).not.toHaveBeenCalled();
  });

  it("no key reaches the fight's window listener, and Esc is No", async () => {
    const { onNo } = open("forfeit");
    const fight = vi.fn();
    window.addEventListener("keydown", fight);
    await fireEvent.keyDown(document.body, { key: "1" });
    expect(fight).not.toHaveBeenCalled();
    expect(onNo).not.toHaveBeenCalled();
    await fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onNo).toHaveBeenCalledTimes(1);
    expect(fight).not.toHaveBeenCalled();
    window.removeEventListener("keydown", fight);
  });
});
