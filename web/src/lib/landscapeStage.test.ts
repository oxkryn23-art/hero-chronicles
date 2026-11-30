import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { layoutWidthFor, viewportContent, stageOrigin, wantsLandscapeStage, STAGE_W, STAGE_H } from "./landscapeStage";

const src = (...parts: string[]) => readFileSync(resolve(process.cwd(), "src", "lib", ...parts), "utf8");

/** A matchMedia that answers `matches` for the stage's own query only. */
const media = (touch: boolean) => (q: string) =>
  ({ matches: touch && q === "(hover: none) and (pointer: coarse)", media: q, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;

describe("the layout viewport the stage asks for", () => {
  it("fits a 1920x1080 stage whole at every phone and tablet aspect, and no wider than it must", () => {
    // [w, h] in the device's CSS px, landscape and portrait
    const screens: Array<[number, number]> = [[844, 390], [932, 430], [740, 360], [667, 375], [1024, 768], [1180, 820], [1920, 1080], [390, 844], [360, 740]];
    for (const [w, h] of screens) {
      const aspect = w / h;
      const lw = layoutWidthFor(aspect);
      const lh = lw / aspect; // what the browser derives
      expect(lw, `${w}x${h}`).toBeGreaterThanOrEqual(STAGE_W);
      expect(lh, `${w}x${h}`).toBeGreaterThanOrEqual(STAGE_H);
      // tight: one side is (within the px of slack) the stage's own
      expect(Math.min(lw - STAGE_W, lh - STAGE_H), `${w}x${h}`).toBeLessThan(2.5);
    }
  });

  it("pins the scale, and rounds it down so the page cannot pan sideways", () => {
    const c = viewportContent(844, 2340);
    const s = Number(/initial-scale=([\d.]+)/.exec(c)![1]);
    expect(c).toMatch(/^width=2340, /);
    expect(c).toContain(`minimum-scale=${s}, maximum-scale=${s}`);
    expect(c).toContain("user-scalable=no");
    expect(s).toBeLessThanOrEqual(844 / 2340);
    expect(844 / 2340 - s).toBeLessThan(1e-6);
  });

  it("centres the stage on whole px", () => {
    expect(stageOrigin(2339, 1080)).toEqual({ x: 209, y: 0 });
    expect(stageOrigin(1920, 1441)).toEqual({ x: 0, y: 180 });
    expect(stageOrigin(1920, 1080)).toEqual({ x: 0, y: 0 });
  });
});

describe("who gets the stage", () => {
  it("a touch-first device does, a mouse does not", () => {
    expect(wantsLandscapeStage({ matchMedia: media(true) })).toBe(true);
    expect(wantsLandscapeStage({ matchMedia: media(false) })).toBe(false);
  });
});

describe("installLandscapeStage", () => {
  beforeEach(() => {
    vi.resetModules();
    document.documentElement.className = "";
    document.documentElement.removeAttribute("style");
    document.head.innerHTML = '<meta name="viewport" content="width=device-width, initial-scale=1.0">';
    document.body.innerHTML = '<div id="app"></div>';
  });

  /** A window whose visual viewport is `w` x `h` (scale 1) and whose matchMedia says `touch`. */
  function fakeWindow(w: number, h: number, touch: boolean) {
    const listeners = new Map<string, () => void>();
    const vv = { width: w, height: h, scale: 1, addEventListener: (t: string, f: () => void) => listeners.set("vv:" + t, f) };
    const win = {
      matchMedia: media(touch),
      visualViewport: vv,
      innerWidth: w,
      innerHeight: h,
      addEventListener: (t: string, f: () => void) => listeners.set(t, f),
      requestAnimationFrame: () => 0,
    } as unknown as Window;
    return { win, vv, fire: (t: string) => listeners.get(t)?.() };
  }

  it("on a desktop changes nothing at all: no class, the meta viewport as it was, the window as the box", async () => {
    const m = await import("./landscapeStage");
    const { win } = fakeWindow(1400, 620, false);
    expect(m.installLandscapeStage(document, win)).toBe(false);
    expect(document.documentElement.className).toBe("");
    expect(document.querySelector("meta")!.getAttribute("content")).toBe("width=device-width, initial-scale=1.0");
    expect(m.stageBox()).toEqual({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight });
  });

  it("on a phone in landscape asks for the stage's viewport and shows no overlay", async () => {
    const m = await import("./landscapeStage");
    const { win } = fakeWindow(844, 390, true);
    expect(m.installLandscapeStage(document, win)).toBe(true);
    expect(document.documentElement.classList.contains("ls-stage")).toBe(true);
    expect(document.querySelector("meta")!.getAttribute("content")).toMatch(new RegExp(`^width=${layoutWidthFor(844 / 390)}, `));
    let up: boolean | null = null;
    m.portrait.subscribe((v) => (up = v))();
    expect(up).toBe(false);
    expect(document.getElementById("app")!.hasAttribute("inert")).toBe(false);
    const box = m.stageBox();
    expect([box.width, box.height]).toEqual([STAGE_W, STAGE_H]);
  });

  it("turned upright shows the overlay and makes the game inert; turned back, neither", async () => {
    const m = await import("./landscapeStage");
    const { win, vv, fire } = fakeWindow(844, 390, true);
    m.installLandscapeStage(document, win);
    let up = false;
    const off = m.portrait.subscribe((v) => (up = v));
    Object.assign(vv, { width: 390, height: 844 });
    fire("resize");
    expect(up).toBe(true);
    expect(document.documentElement.classList.contains("ls-portrait")).toBe(true);
    expect(document.getElementById("app")!.hasAttribute("inert")).toBe(true);
    Object.assign(vv, { width: 844, height: 390 });
    fire("resize");
    expect(up).toBe(false);
    expect(document.getElementById("app")!.hasAttribute("inert")).toBe(false);
    off();
  });

  it("keeps the stage's zoom while the on-screen keyboard is up for a text field, and follows a real resize otherwise", async () => {
    const m = await import("./landscapeStage");
    const { win, vv, fire } = fakeWindow(844, 390, true);
    m.installLandscapeStage(document, win);
    const meta = () => document.querySelector("meta")!.getAttribute("content");
    const before = meta();
    const input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
    Object.assign(vv, { width: 844, height: 170 }); // the keyboard
    fire("vv:resize");
    expect(meta()).toBe(before);
    Object.assign(vv, { width: 844, height: 390 }); // the keyboard goes, the field keeps the focus
    fire("vv:resize");
    expect(meta()).toBe(before);
    input.blur();
    Object.assign(vv, { width: 900, height: 300 }); // not typing: a real change of the screen's shape
    fire("vv:resize");
    expect(meta()).toMatch(new RegExp(`^width=${layoutWidthFor(900 / 300)}, `));
  });
});

describe("full screen on the first touch", () => {
  function fakeDoc(enabled: boolean, grant: boolean) {
    const listeners = new Map<string, () => void>();
    const requestFullscreen = vi.fn(() => (grant ? Promise.resolve() : Promise.reject(new Error("denied"))));
    const doc = {
      fullscreenEnabled: enabled,
      fullscreenElement: null,
      documentElement: { requestFullscreen },
      addEventListener: (t: string, f: () => void) => listeners.set(t, f),
      removeEventListener: (t: string) => listeners.delete(t),
    } as unknown as Document;
    return { doc, requestFullscreen, tap: () => listeners.get("pointerup")?.(), listening: () => listeners.has("pointerup") };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it("asks on the first touch, then locks landscape and stops asking", async () => {
    const { enterFullscreenOnFirstTouch } = await import("./landscapeStage");
    const lock = vi.fn(() => Promise.resolve());
    const { doc, requestFullscreen, tap, listening } = fakeDoc(true, true);
    enterFullscreenOnFirstTouch(doc, { screen: { orientation: { lock } } } as unknown as Window);
    expect(requestFullscreen).not.toHaveBeenCalled();
    tap();
    await flush();
    expect(requestFullscreen).toHaveBeenCalledOnce();
    expect(lock).toHaveBeenCalledWith("landscape");
    expect(listening()).toBe(false);
  });

  it("asks again on the next touch when the browser said no, and never where there is no Fullscreen API", async () => {
    const { enterFullscreenOnFirstTouch } = await import("./landscapeStage");
    const refused = fakeDoc(true, false);
    enterFullscreenOnFirstTouch(refused.doc, {} as Window);
    refused.tap();
    await flush();
    expect(refused.listening()).toBe(true);
    const none = fakeDoc(false, true);
    enterFullscreenOnFirstTouch(none.doc, {} as Window);
    expect(none.listening()).toBe(false);
  });
});

/**
 * landscapeStage.css restates, for the stage, every rule whose result depends
 * on the viewport's vw/vh. Each copy must still say what its component says,
 * with the viewport taken as exactly 1920x1080: this reads the component's own
 * declaration and the stage's, evaluates both, and compares the numbers. A
 * component that changes its rule fails here rather than drifting from the
 * stage's copy.
 */
describe("landscapeStage.css re-points the viewport-sized rules at the stage", () => {
  const css = src("landscapeStage.css");
  const rules: Array<{ file: string; selector: string; stageSelector: string; prop: string }> = [
    { file: "World.svelte", selector: ".world", stageSelector: ".world", prop: "height" },
    { file: "Landing.svelte", selector: ".landing", stageSelector: ".landing", prop: "height" },
    { file: "BattlePrep.svelte", selector: ".nlart", stageSelector: ".nlart", prop: "width" },
    { file: "BattlePrep.svelte", selector: ".nlart", stageSelector: ".nlart", prop: "height" },
    { file: "WorldMapScene.svelte", selector: ".worldmapwrap", stageSelector: ".worldmapwrap", prop: "width" },
    { file: "WorldMapScene.svelte", selector: ".worldmapwrap", stageSelector: ".worldmapwrap", prop: "height" },
    { file: "Adventure.svelte", selector: ".regionwrap", stageSelector: ".regionwrap", prop: "padding" },
    { file: "ChestReward.svelte", selector: ".chestwrap", stageSelector: ".chestwrap", prop: "width" },
    { file: "Window.svelte", selector: ".win", stageSelector: ".winwrap > .win", prop: "max-height" },
  ];

  /** The first `prop: value;` inside the first block opened by `selector {`. */
  function declaration(text: string, selector: string, prop: string): string {
    const esc = selector.replace(/[.*+?^${}()|[\]\\>]/g, "\\$&");
    const block = new RegExp(`(^|[\\s}])${esc}\\s*\\{([^}]*)\\}`, "m").exec(text);
    expect(block, `${selector} { ... }`).not.toBeNull();
    const decl = new RegExp(`(^|[\\s;])${prop}\\s*:\\s*([^;]+);`).exec(block![2]!);
    if (!decl && prop === "font-size") {
      // a `font:` shorthand: the size is the part after the weight, before `/ line-height`
      const font = /(^|[\s;])font\s*:\s*([^;]+);/.exec(block![2]!);
      expect(font, `${selector} { font-size, or font: ... }`).not.toBeNull();
      return font![2]!.split("/")[0]!.trim().replace(/^\d{3}\s+/, "");
    }
    expect(decl, `${selector} { ${prop}: ... }`).not.toBeNull();
    return decl![2]!.trim();
  }

  /** Each whitespace-separated component of a CSS length value, in px, with 100vw = 1920px and 100vh = 100dvh = 1080px. */
  function evaluate(value: string): number[] {
    const parts: string[] = [];
    let depth = 0, cur = "";
    for (const ch of value) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (/\s/.test(ch) && depth === 0) { if (cur) parts.push(cur); cur = ""; } else cur += ch;
    }
    if (cur) parts.push(cur);
    return parts.map((p) => {
      const js = p
        .replace(/([\d.]+)d?vw\b/g, "($1*19.2)")
        .replace(/([\d.]+)d?vh\b/g, "($1*10.8)")
        .replace(/([\d.]+)px\b/g, "$1")
        .replace(/\bmin\(/g, "Math.min(")
        .replace(/\bmax\(/g, "Math.max(")
        .replace(/\bcalc\(/g, "(");
      expect(js, p).toMatch(/^(?:[\d\s.*/+\-(),]|Math\.min|Math\.max|clamp)+$/);
      return Function(`const clamp = (a, b, c) => Math.max(a, Math.min(b, c)); return (${js});`)() as number;
    });
  }

  for (const r of rules) {
    it(`${r.file} ${r.selector} { ${r.prop} }`, () => {
      const original = declaration(src(r.file), r.selector, r.prop);
      // it is a viewport rule - otherwise it has no business being restated
      expect(original).toMatch(/\d(d?vw|d?vh)\b/);
      const stage = declaration(css, `html.ls-stage ${r.stageSelector}`, r.prop);
      expect(stage).not.toMatch(/\d(d?vw|d?vh)\b/);
      const a = evaluate(original), b = evaluate(stage);
      expect(b.length).toBe(a.length);
      a.forEach((v, i) => expect(b[i]).toBeCloseTo(v, 3));
    });
  }

  // The chapter card (LocationIntro) is the one exception: the stage sets its
  // OWN sizes, larger than the 1920 page's (at those the line read ~8 px on an
  // 844x390 phone, 2026-10-19). What holds is that none of its viewport-sized
  // rules is left in vw on the stage, and that the words are not smaller there.
  const card: Array<{ selector: string; prop: string }> = [
    { selector: ".lettering", prop: "width" },
    { selector: ".name", prop: "font-size" },
    { selector: ".ch", prop: "font-size" },
    { selector: ".rule i", prop: "width" },
    { selector: ".part", prop: "font-size" },
    { selector: ".part", prop: "margin-top" },
    { selector: ".sub", prop: "font-size" },
    { selector: ".sub", prop: "margin-top" },
    { selector: ".quote", prop: "font-size" },
    { selector: ".quote", prop: "margin-top" },
    { selector: ".lb", prop: "height" },
    { selector: ".foot", prop: "font-size" },
  ];
  for (const r of card) {
    it(`LocationIntro.svelte ${r.selector} { ${r.prop} }: the stage's own size, in px, no smaller`, () => {
      const original = declaration(src("LocationIntro.svelte"), r.selector, r.prop);
      expect(original).toMatch(/\d(d?vw|d?vh)\b/);
      const stage = declaration(css, `html.ls-stage .locintro ${r.selector}`, r.prop);
      expect(stage).not.toMatch(/\d(d?vw|d?vh)\b/);
      if (r.prop === "font-size") expect(evaluate(stage)[0]!).toBeGreaterThanOrEqual(evaluate(original)[0]! - 0.01);
    });
  }
});

describe("the HUD factors - village 1.4, battle 1.6", () => {
  beforeEach(() => {
    vi.resetModules();
    document.documentElement.className = "";
    document.documentElement.removeAttribute("style");
    document.head.innerHTML = '<meta name="viewport" content="width=device-width, initial-scale=1.0">';
    document.body.innerHTML = '<div id="app"></div>';
  });

  it("never apply off the stage: 1 and no CSS factors on a desktop, the developer's factors on a phone", async () => {
    const touch = (on: boolean) => ({
      matchMedia: media(on), visualViewport: { width: 844, height: 390, scale: 1, addEventListener() {} },
      innerWidth: 844, innerHeight: 390, addEventListener() {}, requestAnimationFrame: () => 0,
      location: { search: "?hudScale=1.9" },
    }) as unknown as Window;
    const desk = await import("./landscapeStage");
    desk.installLandscapeStage(document, touch(false));
    expect(desk.stageHud()).toBe(1);
    expect(desk.stageHudBattle()).toBe(1);
    expect(document.documentElement.style.getPropertyValue("--ls-hud")).toBe("");
    expect(document.documentElement.style.getPropertyValue("--ls-hud-battle")).toBe("");
    vi.resetModules();
    const phone = await import("./landscapeStage");
    phone.installLandscapeStage(document, touch(true));
    // the developer's own numbers (2026-10-11), and no URL can change them any more
    expect(phone.stageHud()).toBe(1.4);
    expect(phone.stageHudBattle()).toBe(1.6);
    expect(document.documentElement.style.getPropertyValue("--ls-hud")).toBe("1.4");
    expect(document.documentElement.style.getPropertyValue("--ls-hud-battle")).toBe("1.6");
  });

  it("the battle HUD and the windows each read their own factor", () => {
    const css = src("landscapeStage.css");
    const layer = css.slice(css.indexOf("html.ls-stage .combathudlayer {"));
    expect(layer.slice(0, layer.indexOf("}"))).toContain("var(--ls-hud-battle, 1)");
    expect(layer.slice(0, layer.indexOf("}"))).not.toMatch(/var\(--ls-hud,/);
    expect(src("combat", "CombatHudScene.svelte")).toContain("stageHudBattle()");
    expect(src("combat", "CombatHudScene.svelte")).not.toMatch(/stageHud\(\)/);
    expect(src("ui", "Stage.svelte")).toMatch(/stageHud\(\)/);
  });

  it("every HUD piece the stylesheet scales is a class its component still has", () => {
    const css = src("landscapeStage.css");
    const world = src("World.svelte");
    for (const [sel, cls] of [[".hud > .tl", "tl"], [".hud > .res", "res"], [".hud > .rail.left", "rail left"], [".hud > .rail.right", "rail right"], [".hud > .bottom", "bottom"], [".chatbox", "chatbox"], [".chatreopen", "chatreopen"]]) {
      expect(css, sel).toContain(`html.ls-stage .world ${sel}`);
      expect(world, cls).toMatch(new RegExp(`class="${cls}"`));
    }
    expect(css).toContain("html.ls-stage .combathudlayer");
    expect(src("combat", "CombatHudScene.svelte")).toContain('class="combathudlayer"');
  });
});

describe("the left rail's place under the profile plate", () => {
  it("is computed from World's own .tl and .rail.left tops (12px, 190px)", () => {
    const world = src("World.svelte");
    expect(world).toMatch(/\.tl \{ top: 12px; left: 12px; \}/);
    expect(world).toMatch(/\.rail\.left \{ left: calc\(30 \* var\(--u\)\); top: 190px; \}/);
    expect(src("landscapeStage.css")).toContain("top: calc(12px + 178px * var(--ls-hud, 1))");
  });
});
