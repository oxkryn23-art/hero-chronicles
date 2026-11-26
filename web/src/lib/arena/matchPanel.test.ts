/**
 * A ranked match the opponent left during the pick is a WIN, shown as the
 * match result with its victory sound - never the red error toast and its
 * error sound ("X left the match.", until 2026-10-19). The numbers below are
 * this file's own (1234 -> 1250, 7 Gold, 3 points), so the panel can only
 * have read them from the settlement it was given.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/svelte";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { liveResultPanel, pickLeftPanel } from "./matchPanel";
import { TRAINING_NOTE } from "../pvpUnrewarded";
import MatchResult from "./MatchResult.svelte";

const won = { outcome: "win" as const, ratingBefore: 1234, ratingAfter: 1250, gold: 7, points: 3 };
const rules = { minTurnsForReward: 9, maxRewardedWinsPerPairPerDay: 2 } as never;

describe("pickLeftPanel", () => {
  it("the opponent's leave is a VICTORY with who left and what it paid", () => {
    const p = pickLeftPanel({ kind: "ranked", opponentName: "Zorvak", settlement: won }, null)!;
    expect(p.title).toBe("VICTORY");
    expect(p.outcome).toBe("win");
    expect(p.rows).toEqual([
      { label: "Opponent", value: "Zorvak left the match" },
      { label: "Elo", value: "1234 → 1250" },
      { label: "Gold", value: "+7", icon: "gold" },
      { label: "Arena Points", value: "3" },
    ]);
  });

  it("says why a win in the pick paid nothing, in the server's own numbers", () => {
    const p = pickLeftPanel({ kind: "ranked", opponentName: "Zorvak", settlement: { ...won, unrewarded: "short-match" } }, rules)!;
    expect(p.note).toBe("No reward: the match ended before 9 turns.");
  });

  it("the player's own leave, or no settlement, shows nothing", () => {
    expect(pickLeftPanel({ kind: "ranked", opponentName: "Zorvak", settlement: { ...won, outcome: "lose" } }, null)).toBeNull();
    expect(pickLeftPanel({ kind: "ranked", opponentName: "Zorvak", settlement: undefined }, null)).toBeNull();
  });

  it("the in-fight panel is the same builder, without the leave row", () => {
    expect(liveResultPanel({ kind: "ranked" }, won, null).rows[1]).toEqual({ label: "Gold", value: "+7", icon: "gold" });
  });

  it("shows a reward row only when it paid something: no \"+0 Gold\" after a loss or a capped win", () => {
    // A loss: Elo moves, nothing is paid - only the Elo row.
    expect(liveResultPanel({ kind: "ranked" }, { ...won, outcome: "lose", ratingAfter: 1220, gold: 0, points: 0 }, null).rows)
      .toEqual([{ label: "Elo", value: "1234 → 1220" }]);
    // A win over the day's Gold cap: the points stand, the Gold row does not.
    expect(liveResultPanel({ kind: "ranked" }, { ...won, gold: 0 }, null).rows)
      .toEqual([{ label: "Elo", value: "1234 → 1250" }, { label: "Arena Points", value: "3" }]);
    expect(liveResultPanel({ kind: "ranked" }, { ...won, gold: 0 }, null).rows.some((r: { value: string }) => /^\+?0$/.test(r.value))).toBe(false);
  });
});

describe("App shows the leave as a result, not as an error", () => {
  const app = readFileSync(resolve(__dirname, "../../App.svelte"), "utf8");

  it("the settled-before-the-fight branch builds the result panel and plays the victory, and sets no error", () => {
    const branch = app.slice(app.indexOf("// Settled before it began"), app.indexOf("takeMinigame(m);", app.indexOf("// Settled before it began")));
    expect(branch).toContain("pickResult = pickLeftPanel(m");
    expect(branch).toContain('playAudio("battle.victory")');
    expect(branch).not.toMatch(/\berror\s*=/);
    expect(app).not.toContain("left the match.`");
  });

  it("renders the result outside the fight, as a dialog to the window under it", () => {
    expect(app).toMatch(/\{#if pickResult\}[\s\S]*?<MatchResult result=\{pickResult\} modal /);
  });
});

describe("the Arena's result in a fight", () => {
  const battle = readFileSync(resolve(process.cwd(), "src/lib/Battle.svelte"), "utf8");
  it("a loss is the chest's scene as DEFEAT, with the match's rows; a win or a draw stays this window", () => {
    expect(battle).toMatch(/\{#if resultReady && pvpResult\?\.outcome === "lose"\}\s*<ChestReward\s+defeat\s+title=\{pvpResult\.title\}[\s\S]*?matchRows=\{pvpResult\.rows\}/);
    expect(battle).toContain(`{#if resultReady && pvpResult && pvpResult.outcome !== "lose"}`);
  });
});

describe("MatchResult as a dialog", () => {
  const realGetContext = HTMLCanvasElement.prototype.getContext;
  const realToDataURL = HTMLCanvasElement.prototype.toDataURL;
  beforeEach(() => {
    // The window kit paints its frames on a canvas jsdom does not have.
    const noop = (): unknown => new Proxy(() => {}, { get: (_t, k) => (k === "then" ? undefined : noop()), apply: () => noop() });
    HTMLCanvasElement.prototype.getContext = (() => noop()) as never;
    HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,";
  });
  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = realGetContext;
    HTMLCanvasElement.prototype.toDataURL = realToDataURL;
  });

  it("marks its layer modal only when asked", () => {
    const panel = pickLeftPanel({ kind: "ranked", opponentName: "Zorvak", settlement: won }, null)!;
    const a = render(MatchResult, { props: { result: panel, onExit: () => {}, modal: true } });
    expect(a.container.querySelector("[data-modal]")).not.toBeNull();
    expect(a.container.textContent).toContain("Zorvak left the match");
    a.unmount();
    const b = render(MatchResult, { props: { result: panel, onExit: () => {} } });
    expect(b.container.querySelector("[data-modal]")).toBeNull();
  });
});

describe("a match against the Training Bot", () => {
  it("shows a training row and the training note - no Elo, Gold or points rows", () => {
    const p = liveResultPanel({ kind: "ranked" }, { ...won, ratingAfter: 1234, gold: 0, points: 0, unrewarded: "training" }, null);
    expect(p.rows).toEqual([{ label: "Match", value: "Training - unranked" }]);
    expect(p.note).toBe(TRAINING_NOTE);
  });
});
