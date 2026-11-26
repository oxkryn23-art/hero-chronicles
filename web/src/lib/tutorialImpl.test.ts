/**
 * The tutorial's fixes on the web side: the alert badges
 * off while the tutorial runs, a dropped connection said in words a player can
 * read, the phone's tutorial words drawn twice as large, the PC line of a
 * conversation, the chest's pictures fetched once, and the knight's word after
 * a tutorial fight that was left.
 */
import { render, screen } from "@testing-library/svelte";
import { get } from "svelte/store";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import AlertBadge from "./ui/AlertBadge.svelte";
import { alertsHidden, hideAlerts, resetAlertsForTest } from "./alerts";
import { withRetry } from "./retry";
import { STAGE_WORDS_ZOOM } from "./landscapeStage";
import { chestPictures, preloadChestPictures, _resetChestPreload } from "./chestPictures";
import { CUT_SHORT_LINES, sentBack } from "./tutorial/cutShort";
import TutorialCoach from "./tutorial/TutorialCoach.svelte";
import { installPcLayout } from "./pcLayout";
import { DEFAULT_CONFIG } from "../../../src/game/config";

const src = (...p: string[]) => readFileSync(join(__dirname, ...p), "utf8");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\>]/g, "\\$&");

afterEach(() => {
  resetAlertsForTest();
  _resetChestPreload();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("alert badges while the tutorial runs", () => {
  it("none is drawn, and each comes back with the tutorial's end", () => {
    hideAlerts(true);
    const off = render(AlertBadge, { props: { label: "x" } });
    expect(off.container.querySelector("[data-alert-badge]")).toBeNull();
    off.unmount();
    hideAlerts(false);
    const on = render(AlertBadge, { props: { label: "x" } });
    expect(on.container.querySelector("[data-alert-badge]")).not.toBeNull();
  });

  it("App sets it from the account's own tutorial flag", () => {
    expect(src("..", "App.svelte")).toMatch(/hideAlerts\(!!account\?\.tutorial\.active\)/);
    expect(get(alertsHidden)).toBe(false);
  });
});

describe("withRetry", () => {
  it("tries again after each wait, then gives up with the last error", async () => {
    const waits: number[] = [];
    let n = 0;
    const load = () => (++n < 3 ? Promise.reject(new Error(`try ${n}`)) : Promise.resolve("ok"));
    await expect(withRetry(load, { waits: [5, 7], sleep: async (ms) => { waits.push(ms); } })).resolves.toBe("ok");
    expect(waits).toEqual([5, 7]);
    n = -10;
    await expect(withRetry(load, { waits: [1], sleep: async () => {} })).rejects.toThrow(/try -8/);
  });

  it("stops at once on an error it was not asked to retry", async () => {
    let n = 0;
    const load = () => { n++; return Promise.reject(new Error("refused")); };
    await expect(withRetry(load, { retryIf: () => false, sleep: async () => {} })).rejects.toThrow("refused");
    expect(n).toBe(1);
  });
});

describe("a dropped connection", () => {
  async function freshApi(fetcher: unknown) {
    vi.resetModules();
    vi.stubGlobal("fetch", fetcher);
    vi.useFakeTimers();
    return import("./api");
  }
  const failing = () => vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));

  it("reads as words, not the browser's 'Failed to fetch', and a GET is asked again first", async () => {
    const fetcher = failing();
    const { api, ApiError, CONNECTION_LOST, CONNECTION_LOST_MESSAGE, GET_RETRY_WAITS_MS } = await freshApi(fetcher);
    const p = api.account().catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const e = (await p) as InstanceType<typeof ApiError>;
    expect(e).toBeInstanceOf(ApiError);
    expect(e.code).toBe(CONNECTION_LOST);
    expect(e.message).toBe("Connection lost. Check your connection and try again.");
    expect(e.message).toBe(CONNECTION_LOST_MESSAGE);
    expect(fetcher).toHaveBeenCalledTimes(1 + GET_RETRY_WAITS_MS.length);
  });

  it("a POST is never sent twice", async () => {
    const fetcher = failing();
    const { api, CONNECTION_LOST } = await freshApi(fetcher);
    const p = api.advanceTutorial("intro").catch((e: { code?: string }) => e);
    await vi.runAllTimersAsync();
    const e = (await p) as { code?: string };
    expect(e.code).toBe(CONNECTION_LOST);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("a GET that comes back on the second try answers normally", async () => {
    let n = 0;
    const fetcher = vi.fn(() =>
      ++n === 1 ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(new Response(JSON.stringify({ ok: 1 }), { status: 200 })),
    );
    const { api } = await freshApi(fetcher);
    const p = api.account();
    await vi.runAllTimersAsync();
    expect(await p).toEqual({ ok: 1 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe("the phone's tutorial words", () => {
  const css = src("landscapeStage.css");
  it("the coach's bar content, its card and every conversation box are drawn STAGE_WORDS_ZOOM larger", () => {
    expect(STAGE_WORDS_ZOOM).toBe(2);
    for (const sel of [".coach .bar > *", ".infowrap .info", ".dlg .box"]) {
      expect(css, sel).toMatch(new RegExp(`html\\.ls-stage ${escape(sel)} \\{ zoom: ${STAGE_WORDS_ZOOM}; \\}`));
    }
    // the bar itself is not zoomed: its own px (bottom, the coach's `top`) would double
    expect(css).not.toMatch(/html\.ls-stage \.coach \.bar \{[^}]*zoom/);
  });

  it("names classes its components still have, and the coach places a bar of the stage's size", () => {
    const coach = src("tutorial", "TutorialCoach.svelte");
    for (const cls of ["coach", "infowrap", "info"]) expect(coach, cls).toMatch(new RegExp(`class="${cls}"`));
    expect(coach).toMatch(/<div class="bar"/);
    expect(src("Dialogue.svelte")).toMatch(/class="dlg"/);
    expect(src("Dialogue.svelte")).toMatch(/class="box"/);
    expect(coach).toMatch(/BAR_H \* stageWords\(\)/);
  });
});

describe("a conversation line's PC words", () => {
  function pcLayoutOn(on: boolean) {
    installPcLayout(document, { matchMedia: () => ({ matches: on, addEventListener() {}, removeEventListener() {} }) } as unknown as Window);
  }
  afterEach(() => pcLayoutOn(false));
  const step = DEFAULT_CONFIG.tutorial.steps.find((s) => s.id === "equip-explained")!;
  const line = step.lines![1]!;
  const props = () => ({ step: { ...step, lines: [line] }, inVillage: true, inBattle: false, playerName: "P", onAdvance: () => {} });

  it("equip-explained says on the PC what the PC window shows", async () => {
    expect(line.pcText).toBeTruthy();
    expect(line.pcText).not.toBe(line.text);
    pcLayoutOn(true);
    render(TutorialCoach, { props: props() });
    expect(await screen.findByText(line.pcText!, {}, { timeout: 4000 })).toBeTruthy();
  });

  it("and the phone keeps its own line", async () => {
    pcLayoutOn(false);
    render(TutorialCoach, { props: props() });
    expect(await screen.findByText(line.text, {}, { timeout: 4000 })).toBeTruthy();
  });
});

describe("the chest's pictures", () => {
  it("are fetched once per page, every one the scene draws", () => {
    const fetcher = vi.fn(() => Promise.resolve(new Response("x")));
    preloadChestPictures(fetcher as never);
    preloadChestPictures(fetcher as never);
    expect(fetcher.mock.calls.map((c) => (c as unknown[])[0])).toEqual(Object.values(chestPictures()));
  });

  it("the scene draws from the same list, and the tutorial's fight asks for them", () => {
    expect(src("ChestScene.svelte")).toMatch(/const SOURCES: Record<string, string> = chestPictures\(\);/);
    expect(src("Battle.svelte")).toMatch(/if \(tutorialFight\) preloadChestPictures\(\)/);
  });
});

describe("the skill's card in the tutorial's fight", () => {
  it("keeps clear of the conversation bar: the 1366x768 case of the audit (step 23)", async () => {
    const { placeCard } = await import("./combat/pcBattle");
    // measured off the audit's before shot at 1366x768: the skills beside the 2nd hero, the bar under the turn order
    const skills = [{ l: 607, t: 449, r: 680, b: 521 }];
    const bar = { l: 323, t: 143, r: 1043, b: 240 };
    const size = { w: 216, h: 110 };
    const free = placeCard({ skills, size, obstacles: [], view: { w: 1366, h: 768 }, gap: 12 });
    const kept = placeCard({ skills, size, obstacles: [bar], view: { w: 1366, h: 768 }, gap: 12 });
    const hit = (p: { left: number; top: number }) => p.left < bar.r && p.left + size.w > bar.l && p.top < bar.b && p.top + size.h > bar.t;
    expect(kept.clear).toBe(true);
    expect(hit(kept)).toBe(false);
    expect(free).toBeTruthy();
  });

  it("the PC battle HUD hands the bar to the card's placing", () => {
    const hud = src("combat", "PcBattleHud.svelte");
    expect(hud).toMatch(/document\.querySelector\("\.coach \.bar"\)/);
    expect(hud).toMatch(/\.\.\.hudBoxes, \.\.\.\(coachBox \? \[coachBox\] : \[\]\)\]/);
  });
});

describe("the knight's word after a tutorial fight that was left", () => {
  it("is due only when the server sent the tutorial back", () => {
    expect(sentBack(24, 18)).toBe(true);
    expect(sentBack(24, 26), "won: on past the rewards").toBe(false);
    expect(sentBack(24, 24)).toBe(false);
    expect(sentBack(undefined, 18)).toBe(false);
  });

  it("is the knight's, in the approved words", () => {
    expect(CUT_SHORT_LINES.map((l) => [l.speaker, l.text])).toEqual([["Knight", "The battle was cut short. Let's try that again."]]);
  });
});
