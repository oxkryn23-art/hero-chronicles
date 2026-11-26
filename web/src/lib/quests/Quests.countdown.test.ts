/**
 * The Quests window counts down to the SERVER's reset: `msToReset` from GET
 * /api/quests, counted from when it arrived. Until 2026-10-28 it counted a
 * full period from when the window opened - the monthly tab showed 720 h with
 * ~130 h left.
 */
import { render } from "@testing-library/svelte";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Quests from "./Quests.svelte";
import type { AllQuestsView } from "../api";

const anything: unknown = new Proxy(function () {}, {
  get: (_t, k) => (k === "then" ? undefined : k === "measureText" ? () => ({ width: 10 }) : anything),
  apply: () => anything,
});
let realGetContext: typeof HTMLCanvasElement.prototype.getContext;
beforeAll(() => {
  realGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = (() => anything) as never;
});
afterAll(() => { HTMLCanvasElement.prototype.getContext = realGetContext; });

const H = 60 * 60 * 1000;

describe("the Quests window's countdown", () => {
  it("shows the server's time left, not a full period from the window's opening", () => {
    // Numbers no period length could produce: 5 h 7 min daily, 130 h monthly.
    const quests = {
      daily: [], weekly: [], monthly: [],
      msToReset: { daily: 5 * H + 7 * 60_000, weekly: 50 * H, monthly: 130 * H },
    } as AllQuestsView;
    const { container } = render(Quests, { quests, onClaim: () => {}, onClaimAll: () => {} });
    const text = container.textContent ?? "";
    expect(text).toMatch(/0(5 : 07 : 00|5 : 06 : 59)/);
    expect(text).not.toMatch(/24 : 00 : 00|23 : 59 : 59/);
  });

  it("shows no time at all before the server has answered", () => {
    const quests = { daily: [], weekly: [], monthly: [] } as AllQuestsView;
    const { container } = render(Quests, { quests, onClaim: () => {}, onClaimAll: () => {} });
    expect(container.textContent).toContain("-- : -- : --");
  });
});
