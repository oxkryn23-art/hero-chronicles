import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/svelte";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import LocationIntro from "./LocationIntro.svelte";
import {
  INTRO_MS, QUIET, REGION_LETTERING, introSeen, letteringReady, locationIntroFor, markIntroSeen, preloadLettering, waitForQuiet,
} from "./locationIntro";
import { LOCATION_NAMES, REGION_CARDS, romanNumeral } from "../../../src/game/regionStages";
import { CHAPTER_CARD_BACKDROP } from "./featureFlags";

const PUBLIC = resolve(__dirname, "../../public");

// The developer's pick "A" (2026-10-19): a chapter card - CHAPTER I, the
// region's name (Nelychbo in its own lettering), the location, its subtitle
// and a line - every word of it from the config (REGION_CARDS, LOCATION_NAMES).
describe("locationIntroFor", () => {
  it("Nelychbo's second row is chapter I / Nelychbo / South, with REGION_CARDS' subtitle and line", () => {
    const card = REGION_CARDS.nightfallen!.cards![1]!;
    expect(locationIntroFor({ region: "nelychbo", location: 2 })).toEqual({
      key: "nelychbo-2", name: "Nelychbo", part: "South", lettering: "/ui/nelychbo2/title-nelychbo.png",
      chapter: "CHAPTER I", subtitle: card.subtitle, quote: card.quote,
    });
  });

  it("every Nelychbo location has a subtitle and a line, short enough for a phone on its side", () => {
    const cards = REGION_CARDS.nightfallen!.cards!;
    expect(cards).toHaveLength(LOCATION_NAMES.nightfallen!.length);
    for (const [i, c] of cards.entries()) {
      const intro = locationIntroFor({ region: "nelychbo", location: i + 1 })!;
      expect(intro.subtitle, `row ${i + 1}`).toBe(c.subtitle);
      expect(intro.quote).toBe(c.quote);
      expect(c.quote.length, c.quote).toBeLessThanOrEqual(60);
      expect(c.subtitle.length, c.subtitle).toBeLessThanOrEqual(24);
      // English, no emoji
      expect(/^[\x20-\x7e]+$/.test(c.subtitle + c.quote), c.quote).toBe(true);
    }
  });

  it("no two Nelychbo locations share a subtitle or a line", () => {
    const cards = REGION_CARDS.nightfallen!.cards!;
    expect(new Set(cards.map((c) => c.subtitle)).size).toBe(cards.length);
    expect(new Set(cards.map((c) => c.quote)).size).toBe(cards.length);
  });

  it("the other regions: their chapter and their name only", () => {
    const w = locationIntroFor({ region: "windhaven", location: 3 })!;
    expect(w).toMatchObject({ name: "Windhaven", part: "Mill Hill", lettering: null, chapter: `CHAPTER ${romanNumeral(REGION_CARDS.windhaven!.chapter)}`, subtitle: null, quote: null });
    expect(locationIntroFor({ region: "hellvorge", location: 1 })?.part).toBe("Ash Gate");
    expect(locationIntroFor({ region: "verdanthia", location: 8 })?.chapter).toBe("CHAPTER III");
  });

  it("every lettering it names is shipped", () => {
    for (const url of Object.values(REGION_LETTERING)) expect(existsSync(resolve(PUBLIC, "." + url)), url).toBe(true);
  });

  it("a fight with no region (the Tower, PvP) or an unknown one has no intro", () => {
    expect(locationIntroFor(null)).toBeNull();
    expect(locationIntroFor({ region: "nowhere", location: 1 })).toBeNull();
  });

  it("writes chapters in Roman numerals", () => {
    expect([1, 2, 3, 4, 9, 14, 40].map(romanNumeral)).toEqual(["I", "II", "III", "IV", "IX", "XIV", "XL"]);
  });
});

describe("introSeen / markIntroSeen", () => {
  beforeEach(() => localStorage.clear());

  it("remembers a location per account", () => {
    expect(introSeen("a", "nelychbo-1")).toBe(false);
    markIntroSeen("a", "nelychbo-1");
    expect(introSeen("a", "nelychbo-1")).toBe(true);
    expect(introSeen("a", "nelychbo-2")).toBe(false);
    expect(introSeen("b", "nelychbo-1")).toBe(false);
  });

  it("survives storage that throws: nothing seen, nothing thrown", () => {
    const get = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    try {
      expect(() => markIntroSeen("a", "nelychbo-1")).not.toThrow();
      expect(introSeen("a", "nelychbo-1")).toBe(false);
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});

/** Frames on a clock the test moves: `frame` queues, `run(gap)` draws one after `gap` ms. */
function frames() {
  let t = 0;
  let queued: (() => void)[] = [];
  return {
    frame: (cb: () => void) => { queued.push(cb); },
    now: () => t,
    run(gap: number) { t += gap; const q = queued; queued = []; for (const cb of q) cb(); },
  };
}

describe("waitForQuiet", () => {
  it("resolves true after QUIET.FRAMES smooth frames in a row", async () => {
    const f = frames();
    const w = waitForQuiet(f.frame, f.now);
    let quiet: boolean | null = null;
    void w.done.then((q) => (quiet = q));
    for (let i = 0; i < QUIET.FRAMES - 1; i++) f.run(16);
    await Promise.resolve();
    expect(quiet).toBeNull();
    f.run(16);
    await Promise.resolve();
    expect(quiet).toBe(true);
  });

  it("starts the count again after a long frame - the battle's first frames", async () => {
    const f = frames();
    const w = waitForQuiet(f.frame, f.now);
    let quiet: boolean | null = null;
    void w.done.then((q) => (quiet = q));
    for (let i = 0; i < QUIET.FRAMES - 1; i++) f.run(16);
    f.run(600); // a long task
    for (let i = 0; i < QUIET.FRAMES - 1; i++) f.run(16);
    await Promise.resolve();
    expect(quiet).toBeNull();
    f.run(16);
    await Promise.resolve();
    expect(quiet).toBe(true);
  });

  it("gives up at QUIET.MAX_MS on a page that never settles", async () => {
    const f = frames();
    const w = waitForQuiet(f.frame, f.now);
    let quiet: boolean | null = null;
    void w.done.then((q) => (quiet = q));
    for (let t = 0; t < QUIET.MAX_MS; t += 100) f.run(100);
    f.run(100);
    await Promise.resolve();
    expect(quiet).toBe(false);
  });
});

/** A frame every 16 ms on the fake clock (jsdom draws none of its own). */
function fakeFrames() {
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
}
/** How long a page drawing at 60 fps takes to read as quiet (waitForQuiet). */
const SETTLE_MS = 16 * (QUIET.FRAMES + 1);

/** An Image whose decode the test finishes by hand (`decoded()`). */
function slowImages() {
  const pending: (() => void)[] = [];
  vi.stubGlobal("Image", class { src = ""; decode() { return new Promise<void>((ok) => pending.push(ok)); } });
  return { decoded: () => { for (const ok of pending.splice(0)) ok(); } };
}

const NELYCHBO_1 = () => locationIntroFor({ region: "nelychbo", location: 1 })!;
const WINDHAVEN_1 = () => locationIntroFor({ region: "windhaven", location: 1 })!;
const cbs = () => ({ onShow: vi.fn(), onRelease: vi.fn(), onDone: vi.fn() });

describe("LocationIntro", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("the whole card: letterbox, chapter, rule, the region's name, the location, its subtitle and its line", () => {
    const intro = NELYCHBO_1();
    const { container } = render(LocationIntro, { props: { intro, ...cbs() } });
    expect(container.querySelectorAll(".lb")).toHaveLength(2);
    expect(container.querySelector(".ch")?.textContent).toBe("CHAPTER I");
    expect(container.querySelector(".rule")).not.toBeNull();
    expect(container.querySelector("img.lettering")?.getAttribute("src")).toBe("/ui/nelychbo2/title-nelychbo.png");
    expect(container.querySelector(".part")?.textContent).toBe("Outskirts");
    expect(container.querySelector(".sub")?.textContent).toBe(intro.subtitle);
    expect(container.querySelector(".quote")?.textContent).toContain(intro.quote!);
    // the decor: the chapter's two ticks, the rule's two lines and three diamonds, the quote's marks, the foot
    expect(container.querySelectorAll(".ch i")).toHaveLength(2);
    expect(container.querySelectorAll(".rule i")).toHaveLength(2);
    expect(container.querySelectorAll(".rule s")).toHaveLength(2);
    expect(container.querySelectorAll(".rule b")).toHaveLength(1);
    expect(container.querySelector(".quote")?.textContent).toBe(`“${intro.quote}”`);
    expect(container.querySelector(".foot")).not.toBeNull();
  });

  it("stands over the scene in the config's backdrop: the veil and the band of shade are there from the first frame", () => {
    const { container } = render(LocationIntro, { props: { intro: NELYCHBO_1(), ...cbs() } });
    const root = container.querySelector(".locintro")!;
    expect(root.classList.contains(CHAPTER_CARD_BACKDROP)).toBe(true);
    expect(root.classList.contains(CHAPTER_CARD_BACKDROP === "soft" ? "sharp" : "soft")).toBe(false);
    expect(root.classList.contains("wait")).toBe(true);
    expect(container.querySelector(".veil")).not.toBeNull();
    expect(container.querySelector(".band")).not.toBeNull();
  });

  it("the default backdrop is the soft one, and only it blurs: the sharp one shows the scene as it is", () => {
    expect(CHAPTER_CARD_BACKDROP).toBe("soft");
    const src = readFileSync(resolve(__dirname, "LocationIntro.svelte"), "utf8").replace(/\r\n/g, "\n");
    const rule = (sel: string) => new RegExp(`\\n {2}${sel.replace(/\./g, "\\.")} \\{([^}]*)\\}`).exec(src)?.[1] ?? "";
    // both spellings: Chrome reads the plain one, Safari the prefixed one
    expect(rule(".soft .veil")).toMatch(/(?:^|[^-])backdrop-filter: blur\(\d+px\)/);
    expect(rule(".soft .veil")).toMatch(/-webkit-backdrop-filter: blur\(\d+px\)/);
    expect(rule(".sharp .veil")).not.toMatch(/filter/);
    expect(rule(".sharp .veil")).toMatch(/transparent \d+%/);
    // both leave with the card, by opacity alone
    expect(src).toContain(".out .veil, .out .band { opacity: 0; }");
  });

  it("the short card (a location seen before): the name and the location only", () => {
    const { container } = render(LocationIntro, { props: { intro: NELYCHBO_1(), short: true, ...cbs() } });
    expect(container.querySelector(".lb")).toBeNull();
    expect(container.querySelector(".ch")).toBeNull();
    expect(container.querySelector(".quote")).toBeNull();
    expect(container.querySelector(".sub")).toBeNull();
    expect(container.querySelector(".foot")).toBeNull();
    expect(container.querySelector(".part")?.textContent).toBe("Outskirts");
  });

  it("a region with no lettering writes its name out", () => {
    const { container } = render(LocationIntro, { props: { intro: WINDHAVEN_1(), ...cbs() } });
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector(".name")?.textContent).toBe("Windhaven");
    expect(container.querySelector(".ch")?.textContent).toBe("CHAPTER II");
  });

  it("stays still and dark until the page draws smoothly, then flies in, holds and leaves - ~2.5 s", async () => {
    fakeFrames();
    const c = cbs();
    const { container } = render(LocationIntro, { props: { intro: WINDHAVEN_1(), ...c } });
    const root = () => container.querySelector(".locintro")!;
    expect(root().classList.contains("wait")).toBe(true);
    await vi.advanceTimersByTimeAsync(16 * QUIET.FRAMES - 8);
    expect(c.onShow).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(8);
    expect(c.onShow).toHaveBeenCalledTimes(1);
    const F = INTRO_MS.FULL;
    await vi.advanceTimersByTimeAsync(F.ARRIVE);
    expect(root().classList.contains("hold")).toBe(true);
    await vi.advanceTimersByTimeAsync(F.HOLD);
    expect(root().classList.contains("out")).toBe(true);
    expect(c.onRelease).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(F.LEAVE);
    expect(c.onRelease).toHaveBeenCalledTimes(1);
    expect(c.onDone).toHaveBeenCalledTimes(1);
    expect(F.ARRIVE + F.HOLD + F.LEAVE).toBeGreaterThanOrEqual(2300);
    expect(F.ARRIVE + F.HOLD + F.LEAVE).toBeLessThanOrEqual(2700);
  });

  it("the short card takes ~1 s", async () => {
    fakeFrames();
    const c = cbs();
    render(LocationIntro, { props: { intro: WINDHAVEN_1(), short: true, ...c } });
    await vi.advanceTimersByTimeAsync(16 * QUIET.FRAMES);
    expect(c.onShow).toHaveBeenCalledTimes(1);
    const S = INTRO_MS.SHORT;
    vi.advanceTimersByTime(S.ARRIVE + S.HOLD + S.LEAVE);
    expect(c.onDone).toHaveBeenCalledTimes(1);
    expect(S.ARRIVE + S.HOLD + S.LEAVE).toBeLessThanOrEqual(1100);
  });

  it("waits through a page that does not draw smoothly - but never past QUIET.MAX_MS", () => {
    vi.useFakeTimers();
    // a frame only every 120 ms: never quiet
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 120));
    vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
    const c = cbs();
    render(LocationIntro, { props: { intro: WINDHAVEN_1(), ...c } });
    vi.advanceTimersByTime(QUIET.MAX_MS - 1);
    expect(c.onShow).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(c.onShow).toHaveBeenCalledTimes(1);
  });

  it("waits for its lettering to be decoded", async () => {
    fakeFrames();
    const images = slowImages();
    const c = cbs();
    const intro = { ...NELYCHBO_1(), lettering: "/test/decoded-late.png" };
    render(LocationIntro, { props: { intro, ...c } });
    await vi.advanceTimersByTimeAsync(SETTLE_MS * 3);
    expect(c.onShow, "still decoding").not.toHaveBeenCalled();
    images.decoded();
    await vi.advanceTimersByTimeAsync(1);
    expect(c.onShow).toHaveBeenCalledTimes(1);
    expect(letteringReady(intro.lettering)).toBe(true);
  });

  it("a lettering preloaded at the fight's start (App) costs no wait", async () => {
    fakeFrames();
    const images = slowImages();
    const url = "/test/preloaded.png";
    const ready = preloadLettering(url);
    images.decoded();
    await ready;
    const c = cbs();
    render(LocationIntro, { props: { intro: { ...NELYCHBO_1(), lettering: url }, ...c } });
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(c.onShow).toHaveBeenCalledTimes(1);
  });

  it("a click sends it off at once", async () => {
    fakeFrames();
    const c = cbs();
    const { container } = render(LocationIntro, { props: { intro: WINDHAVEN_1(), ...c } });
    await vi.advanceTimersByTimeAsync(SETTLE_MS + 100);
    expect(c.onShow).toHaveBeenCalledTimes(1);
    void fireEvent.click(container.querySelector(".locintro")!);
    vi.advanceTimersByTime(INTRO_MS.SKIP_LEAVE);
    expect(c.onDone).toHaveBeenCalledTimes(1);
  });

  it("Space and Esc send it off - and the battle's own keys never see them", async () => {
    for (const key of [" ", "Escape"]) {
      fakeFrames();
      const c = cbs();
      const seen: string[] = [];
      const battleKeys = (e: KeyboardEvent) => seen.push(e.key);
      window.addEventListener("keydown", battleKeys);
      const { unmount } = render(LocationIntro, { props: { intro: WINDHAVEN_1(), ...c } });
      await vi.advanceTimersByTimeAsync(SETTLE_MS + 100);
      expect(c.onShow, key).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      vi.advanceTimersByTime(INTRO_MS.SKIP_LEAVE);
      expect(c.onDone, key).toHaveBeenCalledTimes(1);
      expect(seen, key).toEqual([]);
      window.removeEventListener("keydown", battleKeys);
      unmount();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("a skip before it moved ends it at once, with no sound", () => {
    fakeFrames();
    const c = cbs();
    const { container } = render(LocationIntro, { props: { intro: WINDHAVEN_1(), ...c } });
    void fireEvent.click(container.querySelector(".locintro")!);
    expect(c.onDone).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(QUIET.MAX_MS + 3000);
    expect(c.onShow).not.toHaveBeenCalled();
    expect(c.onDone).toHaveBeenCalledTimes(1);
  });

  it("reserves the lettering's box: the PNG's own size", () => {
    const { container } = render(LocationIntro, { props: { intro: NELYCHBO_1(), ...cbs() } });
    const img = container.querySelector("img.lettering")!;
    const png = readFileSync(resolve(PUBLIC, "." + REGION_LETTERING.nelychbo!));
    expect([img.getAttribute("width"), img.getAttribute("height")]).toEqual([String(png.readUInt32BE(16)), String(png.readUInt32BE(20))]);
  });

  it("moves only transform and opacity", () => {
    const src = readFileSync(resolve(__dirname, "LocationIntro.svelte"), "utf8");
    const transitions = [...src.matchAll(/transition: ([^;]+);/g)].map((m) => m[1]!);
    expect(transitions.length).toBeGreaterThan(0);
    // painted while it waits, never seen: at opacity 0 its first visible frame painted it all at once
    const rest = /\n {2}\.card \{[^}]*opacity: ([\d.]+);/.exec(src);
    expect(Number(rest?.[1])).toBeGreaterThan(0);
    expect(Number(rest?.[1])).toBeLessThan(0.01);
    for (const t of transitions) for (const part of t.replace(/\([^)]*\)/g, "").split(",")) expect(part.trim().split(" ")[0], t).toMatch(/^(opacity|transform)$/);
  });
});

describe("App and the card", () => {
  const app = readFileSync(resolve(__dirname, "../App.svelte"), "utf8");

  it("sounds battle.start with the card, and at the loading screen's end only when there is none", () => {
    expect(app).toContain('playAudio("battle.start"); if (account && locIntro) markIntroSeen(account.id, locIntro.key);');
    expect(app).toContain('if (!locIntro) playAudio("battle.start");');
    expect(app.match(/playAudio\("battle\.start"\)/g)).toHaveLength(2);
  });

  it("holds the first turn and the tutorial while it shows, hides the battle's HUD under it, and preloads the lettering", () => {
    expect(app).toContain("startHeld={battleWarming || locIntroHolding}");
    expect(app).toContain("introVeil={!!locIntro && !battleWarming}");
    expect(app).toContain("tutorialMark={account?.tutorial.active && !battleWarming && !locIntroHolding ?");
    expect(app).toContain("onRelease={() => (locIntroHolding = false)}");
    expect(app).toContain("void preloadLettering(locationIntroFor(official)?.lettering);");
  });

  it("the short card for a location this account has seen", () => {
    expect(app).toContain("locIntroShort = !!(locIntro && account && introSeen(account.id, locIntro.key));");
    expect(app).toContain("short={locIntroShort}");
  });
});
