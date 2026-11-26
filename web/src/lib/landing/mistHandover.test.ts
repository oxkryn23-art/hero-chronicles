/**
 * The one WebGL mist across the screens (landing/mistKeeper.ts): made on the boot splash, taken over by the landing
 * as the splash fades - the very canvas - and by the loading screen after PLAY; dropped when nobody shows it.
 * jsdom has no WebGL, so the mist here is a stand-in with the Mist's shape; what is tested is who holds its canvas.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/svelte";
import { tick } from "svelte";
import Landing from "../Landing.svelte";
import { TITLE_FONT, TITLE_TEXT } from "../boot/bootLook";
import Loading from "../Loading.svelte";
import { KEEP_MS, dropMist, holdForSplash, holdMist, splashMist, takeMist } from "./mistKeeper";
import type { Mist } from "./mist";

vi.mock("../audio/landingMusic", () => ({
  landingMusic: () => ({ on: false, arm() {}, leave() {}, toggle() { return false; }, firstGesture() {} }),
}));

function fakeMist(fade = 1) {
  const canvas = document.createElement("canvas");
  canvas.className = "bl-gl";
  const m = {
    element: canvas, loaded: true, fade, calm: false, meter: { fps: () => 60 },
    start: vi.fn(), stop: vi.fn(), destroy: vi.fn(), resize: vi.fn(), setCalm: vi.fn(),
    parallax: vi.fn(), pointer: vi.fn(), press: vi.fn(), lift: vi.fn(),
    out: false, fadeOut: vi.fn(),
  };
  return m as typeof m & Mist;
}
/** A splash on the page with a boot-splash.js stand-in whose fade the test starts. */
function fakeSplash() {
  const el = document.createElement("div");
  el.id = "boot-splash";
  el.innerHTML = '<div class="bl-scene"></div>';
  document.body.appendChild(el);
  const fades: (() => void)[] = [];
  (window as unknown as { __boot: object }).__boot = {
    el, set() {}, shown: () => 0.6, gone: () => false, onFade: (cb: () => void) => fades.push(cb), finish() {},
  };
  return {
    el,
    scene: el.querySelector(".bl-scene")!,
    fade() { fades.splice(0).forEach((f) => f()); el.remove(); },
  };
}
const noop = { onPlay: () => {} };

// a browser that has answered the age window before (legal.ts), whatever the age is
beforeEach(() => { localStorage.clear(); });
afterEach(() => {
  vi.useRealTimers();
  dropMist();
  document.getElementById("boot-splash")?.remove();
  delete (window as unknown as { __boot?: object }).__boot;
});

describe("the landing under the splash", () => {
  it("leaves the splash's mist where it is until the splash fades, then takes the very canvas over and runs it", async () => {
    const s = fakeSplash();
    const m = fakeMist();
    s.scene.appendChild(m.element);
    holdForSplash(m);
    const { container } = render(Landing, { props: { stats: null, ...noop } });
    await tick();
    const slot = container.querySelector(".mistslot")!;
    expect(slot).not.toBeNull();
    expect(slot.children.length, "nothing of its own under the splash").toBe(0);
    expect(m.element.parentElement).toBe(s.scene);
    s.fade();
    await tick();
    expect(m.element.parentElement, "the splash's canvas, moved in").toBe(slot);
    expect(m.start).toHaveBeenCalled();
    expect(m.destroy).not.toHaveBeenCalled();
    expect(splashMist()).toBeNull();
  });

  it("its words, controls and lights wait under the splash and come in as it fades", async () => {
    const s = fakeSplash();
    const { container } = render(Landing, { props: { stats: null, ...noop } });
    const root = container.querySelector(".landing")!;
    expect(root.classList.contains("veiled")).toBe(true);
    s.fade();
    await tick();
    expect(root.classList.contains("veiled")).toBe(false);
  });

  it("without a splash nothing waits", () => {
    const { container } = render(Landing, { props: { stats: null, ...noop } });
    expect(container.querySelector(".landing")!.classList.contains("veiled")).toBe(false);
  });

  it("says it is drawn once its painting is decoded and its title's face (Cinzel) has loaded - not before", async () => {
    let release!: () => void;
    const gate = new Promise<void>((ok) => (release = ok));
    let faceIn!: () => void;
    const faceGate = new Promise<void>((ok) => (faceIn = ok));
    // jsdom has no decode() and no document.fonts: the browser's, standing in
    const decode = vi.fn(() => gate);
    const load = vi.fn(() => faceGate);
    Object.defineProperty(HTMLImageElement.prototype, "decode", { value: decode, configurable: true, writable: true });
    Object.defineProperty(document, "fonts", { value: { load }, configurable: true });
    try {
      const onDrawn = vi.fn();
      render(Landing, { props: { stats: null, ...noop, onDrawn } });
      await tick();
      await Promise.resolve();
      expect(onDrawn).not.toHaveBeenCalled();
      expect(decode).toHaveBeenCalledTimes(1); // the painting; the title is text, not a picture
      expect(load).toHaveBeenCalledWith(TITLE_FONT, TITLE_TEXT);
      release();
      await gate;
      await Promise.resolve();
      await Promise.resolve();
      expect(onDrawn).not.toHaveBeenCalled(); // the painting alone is not enough
      faceIn();
      await faceGate;
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      expect(onDrawn).toHaveBeenCalledTimes(1);
    } finally {
      delete (HTMLImageElement.prototype as { decode?: unknown }).decode;
      delete (document as { fonts?: unknown }).fonts;
    }
  });
});

describe("after PLAY", () => {
  it("the loading screen takes the landing's mist over, and the landing gives it up rather than destroy it", async () => {
    const m = fakeMist();
    holdForSplash(m); // as if the splash had made it
    const s = fakeSplash();
    const landing = render(Landing, { props: { stats: null, ...noop } });
    s.fade();
    await tick();
    landing.unmount();
    expect(m.destroy).not.toHaveBeenCalled();
    expect(m.stop).toHaveBeenCalled();
    const { container } = render(Loading, { props: { message: "Entering Hero Chronicles…", progress: 0.2 } });
    await tick();
    expect(m.element.parentElement).toBe(container.querySelector(".bl-scene"));
    expect(container.querySelector(".loading")!.classList.contains("arrive")).toBe(true);
  });

  it("once that screen has come in, the WebGL mist fades back into the CSS strips and is let go - the village starts its own WebGL", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    const m = fakeMist();
    holdMist(m);
    const { container } = render(Loading, { props: { message: "Entering Hero Chronicles…", progress: 0.2 } });
    await tick();
    expect(m.element.parentElement).toBe(container.querySelector(".bl-scene"));
    expect(m.fadeOut).not.toHaveBeenCalled();
    vi.advanceTimersByTime(700);
    expect(m.fadeOut).toHaveBeenCalledTimes(1);
    expect(m.destroy).not.toHaveBeenCalled();
    m.fade = 0;
    m.out = true;
    vi.advanceTimersByTime(50);
    expect(m.destroy).toHaveBeenCalledTimes(1);
    expect(m.element.isConnected).toBe(false);
    await tick();
    expect(container.querySelector<HTMLElement>(".loading")!.style.getPropertyValue("--gl")).toBe("0");
  });

  it("a loading screen under the splash never takes the splash's mist", async () => {
    const s = fakeSplash();
    const m = fakeMist();
    s.scene.appendChild(m.element);
    holdForSplash(m);
    render(Loading, { props: { message: "Entering Hero Chronicles…", progress: 0.2 } });
    await tick();
    expect(m.element.parentElement).toBe(s.scene);
  });

  it("a mist nobody shows is destroyed after KEEP_MS - its WebGL context given back", () => {
    vi.useFakeTimers();
    const m = fakeMist();
    holdMist(m);
    vi.advanceTimersByTime(KEEP_MS - 1);
    expect(m.destroy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(m.destroy).toHaveBeenCalledTimes(1);
    expect(takeMist()).toBeNull();
  });
});
