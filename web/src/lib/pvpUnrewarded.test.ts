/**
 * A ranked win that paid nothing says why. The panel used
 * to show "Elo 200 → 200", a zero reward row, and no explanation at all.
 */
import { afterAll, beforeAll, describe, it, expect } from "vitest";
import { render, screen, waitFor } from "@testing-library/svelte";
import Battle from "./Battle.svelte";
import { unrewardedNote } from "./pvpUnrewarded";
import { DEFAULT_CONFIG } from "../../../src/game/config";

// The result window is the village kit, which paints its frames on a canvas;
// jsdom has none (the same stub as arena/RankedPick.test.ts).
const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : anything),
  apply: () => anything,
});
let realGetContext: typeof HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  realGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
});
afterAll(() => { HTMLCanvasElement.prototype.getContext = realGetContext; });

const LIVE = DEFAULT_CONFIG.pvp.live;
const RULES = {
  minTurnsForReward: LIVE.minTurnsForReward,
  minFightMs: LIVE.minFightMs,
  maxRewardedWinsPerPairPerDay: LIVE.maxRewardedWinsPerPairPerDay,
};

describe("why a ranked win paid nothing", () => {
  it("quotes the server's own thresholds, not numbers of its own", () => {
    // Prove ORIGIN: the rule the player is told has to be the rule the server
    // holds them to, so the text is built from the config the server serves.
    expect(unrewardedNote("short-match", RULES)).toContain(String(LIVE.minTurnsForReward));
    expect(unrewardedNote("pair-cap", RULES)).toContain(String(LIVE.maxRewardedWinsPerPairPerDay));
    expect(unrewardedNote("too-fast", RULES)).toContain(String(LIVE.minFightMs / 1000));
    // The verdict that froze both sides needs no number, and comes on a loss too.
    expect(unrewardedNote("linked", null)).toMatch(/same address or device/);
    expect(unrewardedNote("short-match", RULES)).toMatch(/^No reward: the match ended before \d+ turns\.$/);
  });

  it("says nothing when there is nothing to explain", () => {
    // A paid win, and a reason this build does not know (an older client
    // against a newer server) — silence beats a guess.
    expect(unrewardedNote(undefined, RULES)).toBeNull();
    expect(unrewardedNote("mystery" as never, RULES)).toBeNull();
    // Config not loaded yet: no half-written sentence with an undefined in it.
    expect(unrewardedNote("short-match", null)).toBeNull();
  });

  it("reaches the result card, under the rows", async () => {
    const finished = {
      status: "finished" as const,
      result: {
        outcome: "win" as const,
        turns: 4,
        log: [],
        finalState: [
          { id: "ally-0", name: "Knight", side: "ally" as const, hp: 80, maxHp: 100, alive: true },
          { id: "enemy-0", name: "Goblin", side: "enemy" as const, hp: 0, maxHp: 100, alive: false },
        ],
        survivors: { allies: ["ally-0"], enemies: [] },
      },
    };
    const note = unrewardedNote("short-match", RULES)!;
    const { container } = render(Battle, {
      props: {
        battle: finished,
        pvpResult: {
          title: "VICTORY",
          outcome: "win" as const,
          rows: [
            { label: "Elo", value: "200 → 200" },
            { label: "Arena Points", value: "4" },
          ],
          note,
        },
        onSubmit: () => {},
        onExit: () => {},
      },
    });
    await waitFor(() => expect(screen.getByText("VICTORY")).toBeTruthy());
    const el = container.querySelector(".mr-note");
    expect(el?.textContent).toBe(note);
    // Under the rows, not instead of them — the Elo line still shows.
    expect(container.querySelectorAll(".mr-row").length).toBe(2);
    expect(el!.compareDocumentPosition(container.querySelector(".mr-row")!))
      .toBe(Node.DOCUMENT_POSITION_PRECEDING);
  });

  it("draws no note line at all on a paid win", async () => {
    const finished = {
      status: "finished" as const,
      result: {
        outcome: "win" as const, turns: 40, log: [],
        finalState: [{ id: "ally-0", name: "Knight", side: "ally" as const, hp: 80, maxHp: 100, alive: true }],
        survivors: { allies: ["ally-0"], enemies: [] },
      },
    };
    const { container } = render(Battle, {
      props: {
        battle: finished,
        pvpResult: {
          title: "VICTORY", outcome: "win" as const,
          rows: [{ label: "Elo", value: "200 → 214" }],
          note: unrewardedNote(undefined, RULES),
        },
        onSubmit: () => {}, onExit: () => {},
      },
    });
    await waitFor(() => expect(screen.getByText("VICTORY")).toBeTruthy());
    expect(container.querySelector(".mr-note")).toBeNull();
  });
});
