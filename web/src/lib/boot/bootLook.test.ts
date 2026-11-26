/**
 * The loading look (the developer's brief, 2026-11-05): index.html's boot splash, the app's loading screen and the
 * landing are one drawing - the landing's painting in the landing's box, its title in the landing's place, the mist
 * moving from the first frame. Files are read from the web package root, where vitest runs.
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { render } from "@testing-library/svelte";
import Loading from "../Loading.svelte";
import Landing from "../Landing.svelte";
import { FINISH, CREEP_MS, CREEP_SHARE, EASE_MS } from "../loadingRing";
import { PLATE_FALLBACK, PLATE_SIZES, PLATE_SRCSET, TITLE_FONT, TITLE_SVG, TITLE_TEXT } from "./bootLook";
import { appCssAfterSplash, bootMistEntry } from "../../../bootMistEntry";

const html = () => readFileSync("index.html", "utf8");
const splash = () => {
  const doc = new DOMParser().parseFromString(html(), "text/html");
  return doc.getElementById("boot-splash")!;
};
const style = () => html().match(/<style id="boot-look">([\s\S]*?)<\/style>/)![1]!;

describe("the first paint has the picture and the mist, inline", () => {
  it("index.html inlines the very bytes of the blurred plate, the mist's texture and its mask", () => {
    for (const [prop, file] of [["--bl-lqip", "plate-lqip.webp"], ["--bl-fog", "fog-lqip.webp"], ["--bl-mask", "fog-mask-lqip.webp"]]) {
      const m = style().match(new RegExp(`${prop}: url\\(data:image/webp;base64,([A-Za-z0-9+/=]+)\\)`));
      expect(m, prop).not.toBeNull();
      expect(m![1], prop).toBe(readFileSync(`src/lib/boot/${file}`).toString("base64"));
    }
  });

  it("the inlined pictures stay small: the blurred plate 2-4 KB of base64 at most, all three under 7 KB", () => {
    const sizes = ["plate-lqip.webp", "fog-lqip.webp", "fog-mask-lqip.webp"].map((f) => Math.ceil(readFileSync(`src/lib/boot/${f}`).length / 3) * 4);
    expect(sizes[0]).toBeLessThanOrEqual(4096);
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThan(7 * 1024);
  });

  it("the blurred plate is drawn in the landing's box, and the mist's strips are on the splash from the start", () => {
    const s = splash();
    expect(style()).toMatch(/\.bl-scene \{[^}]*background: #070a17 var\(--bl-lqip\) 0 0 \/ 100% 100% no-repeat;/);
    const strips = s.querySelectorAll(".bl-scene .bl-mist .bl-fog i");
    expect(strips.length).toBe(4);
    // they move by CSS alone - no script starts them
    expect(style()).toMatch(/\.bl-fog i \{[^}]*animation: bl-drift-r 150s linear infinite;/);
    // under the mask baked from the foreground, as on the landing
    expect(style()).toMatch(/\.bl-fogs \{[^}]*mask: var\(--bl-mask\)/);
  });

  it("reduced motion slows the CSS mist and never stops it", () => {
    const reduced = style().match(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n {6}\}/)![1]!;
    expect(reduced).toMatch(/\.bl-fog i \{ animation-duration: 600s; \}/);
    expect(reduced).not.toMatch(/\.bl-fog[^{]*\{[^}]*animation: none/);
  });

  it("bare, the splash lets the landing under it show: no picture, no background of its own - only shade and words fade", () => {
    expect(style()).toContain("#boot-splash.bl-bare, #boot-splash.bl-bare::before { background: transparent; }");
    expect(style()).toContain("#boot-splash.bl-bare .bl-scene, #boot-splash.bl-bare::before { visibility: hidden; }");
  });

  it("the CSS mist gives way as the WebGL one comes in (--gl), never both at full", () => {
    expect(style()).toMatch(/\.bl-mist \{[^}]*opacity: calc\(1 - var\(--gl, 0\)\);/);
  });
});

describe("one picture, fetched once", () => {
  it("the splash's plate asks for the landing's files, by the landing's own srcset and sizes", () => {
    const s = splash();
    const plate = s.querySelector(".bl-scene picture source")!;
    expect(plate.getAttribute("srcset")).toBe(PLATE_SRCSET);
    expect(plate.getAttribute("sizes")).toBe(PLATE_SIZES);
    expect(s.querySelector("img.bl-plate")!.getAttribute("src")).toBe(PLATE_FALLBACK);

    const { container } = render(Landing, { props: { stats: null, onPlay: () => {} } });
    expect(container.querySelector("img.plate")!.closest("picture")!.querySelector("source")!.getAttribute("srcset")).toBe(PLATE_SRCSET);
    expect(container.querySelector("img.plate")!.closest("picture")!.querySelector("source")!.getAttribute("sizes")).toBe(PLATE_SIZES);
  });

  it("the plate is preloaded at high priority with the same srcset and sizes - and no title picture is asked for", () => {
    const links = [...new DOMParser().parseFromString(html(), "text/html").querySelectorAll('link[rel="preload"][as="image"]')];
    const plate = links.find((l) => l.getAttribute("imagesrcset") === PLATE_SRCSET);
    expect(plate?.getAttribute("imagesizes")).toBe(PLATE_SIZES);
    expect(plate?.getAttribute("fetchpriority")).toBe("high");
    expect(plate?.getAttribute("type")).toBe("image/webp");
    expect(links).toHaveLength(1);
    expect(html()).not.toMatch(/landing\/v2\/title-/);
  });

  it("the app's loading screen draws the splash's drawing: the same parts, in the same order, with the same pictures", () => {
    const skeleton = (root: Element) =>
      [...root.querySelectorAll("*")].map((e) => [...e.classList].filter((c) => c.startsWith("bl-")).sort().join(".")).filter(Boolean).join(" ");
    const { container } = render(Loading, { props: { message: "Loading game…", progress: 0.3 } });
    const screen = container.querySelector(".loading.bl")!;
    expect(screen).not.toBeNull();
    expect(skeleton(screen)).toBe(skeleton(splash()));
    expect(screen.querySelector(".bl-scene source")!.getAttribute("srcset")).toBe(PLATE_SRCSET);
    expect(screen.querySelector(".bl-title svg text")!.textContent).toBe(TITLE_TEXT);
  });

  it("the splash's first words are the app's first loading words", () => {
    const app = readFileSync("src/App.svelte", "utf8");
    const first = app.match(/let loadingMsg = \$state\("([^"]*)"\)/)![1];
    expect(splash().querySelector(".bl-msg")!.textContent).toBe(first);
  });
});

describe("what moves on the splash is a file, never inline", () => {
  it("no inline script at all (the CSP is script-src 'self') and no event-handler attribute", () => {
    const scripts = [...html().matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
    expect(scripts.length).toBeGreaterThan(0);
    const inline = scripts.filter((m) => !/\bsrc=/.test(m[1]!));
    expect(inline.length).toBe(0);
    expect(html()).not.toMatch(/\son(load|error|click)=/);
    expect(html()).toMatch(/<script src="\/boot-splash\.js" async><\/script>/);
  });

  it("boot-splash.js creeps and ends as loadingRing.ts does (the same numbers)", () => {
    const js = readFileSync("public/boot-splash.js", "utf8");
    const num = (k: string) => Number(js.match(new RegExp(`\\b${k} = ([0-9.]+)`))![1]);
    expect(num("EASE_MS")).toBe(EASE_MS);
    expect(num("CREEP_MS")).toBe(CREEP_MS);
    expect(num("CREEP_SHARE")).toBe(CREEP_SHARE);
    expect(num("FILL_MS")).toBe(FINISH.FILL_MS);
    expect(num("MIN_FILL_MS")).toBe(FINISH.MIN_FILL_MS);
    expect(num("HOLD_MS")).toBe(FINISH.HOLD_MS);
  });

  it("the WebGL mist is a module of its own, put right after the splash - not in the game's bundle", () => {
    const plugin = bootMistEntry();
    const hook = plugin.transformIndexHtml as { handler: (h: string, ctx: object) => string };
    const page = html();
    // dev: the source
    expect(hook.handler(page, {})).toMatch(/<script type="module" async crossorigin src="\/src\/lib\/boot\/bootMist\.ts"><\/script>\s*<!-- \/boot-splash -->/);
    // build: the entry chunk the build made of it
    const bundle = { a: { type: "chunk", isEntry: true, name: "bootMist", fileName: "assets/bootMist-X1.js" }, b: { type: "chunk", isEntry: true, name: "index", fileName: "assets/index-Y2.js" } };
    const built = hook.handler(page, { bundle });
    expect(built).toMatch(/src="\/assets\/bootMist-X1\.js"><\/script>\s*<!-- \/boot-splash -->/);
    expect(built).not.toMatch(/index-Y2/);
    // and the build has it as an entry of its own
    const cfg = (plugin.config as (c: object, e: { command: string }) => { build: { rollupOptions: { input: Record<string, string> } } })({}, { command: "build" });
    expect(Object.keys(cfg.build.rollupOptions.input).sort()).toEqual(["bootMist", "index"]);
    expect(cfg.build.rollupOptions.input.bootMist).toMatch(/src[\\/]lib[\\/]boot[\\/]bootMist\.ts$/);
  });
});

describe("no stylesheet holds the splash's first paint back", () => {
  it("the head links no stylesheet; the fonts' stands after the splash, before the app", () => {
    const page = html();
    const head = page.slice(0, page.indexOf("</head>"));
    expect(head).not.toMatch(/<link[^>]*rel="stylesheet"|<link href="[^"]*\.css" rel="stylesheet"/);
    const fonts = page.indexOf('<link href="/fonts/fonts.css" rel="stylesheet" />');
    expect(fonts).toBeGreaterThan(page.indexOf("<!-- /boot-splash -->"));
    expect(fonts).toBeLessThan(page.indexOf('<div id="app">'));
  });

  it("a build's CSS link is moved out of the head to right before the app", () => {
    const hook = appCssAfterSplash().transformIndexHtml as { handler: (h: string) => string };
    const built = html().replace("</head>", '    <link rel="stylesheet" crossorigin href="/assets/index-Z9.css">\n  </head>');
    const out = hook.handler(built);
    const head = out.slice(0, out.indexOf("</head>"));
    expect(head).not.toContain("index-Z9.css");
    expect(out).toMatch(/<link rel="stylesheet" crossorigin href="\/assets\/index-Z9\.css">\s*<div id="app">/);
    expect(out.indexOf("index-Z9.css")).toBeGreaterThan(out.indexOf("<!-- /boot-splash -->"));
  });

  it("the splash's words wait for Cinzel, declared inline as fonts.css declares it, and show anyway after 3 s", () => {
    const fontsCss = readFileSync("public/fonts/fonts.css", "utf8");
    const latin = fontsCss.match(/src: url\("\/fonts\/cinzel-latin\.woff2"\) format\("woff2"\);\s*unicode-range: ([^;]+);/)![1];
    expect(style()).toContain(`src: url("/fonts/cinzel-latin.woff2") format("woff2");`);
    expect(style()).toContain(`unicode-range: ${latin};`);
    expect(style()).toMatch(/#boot-splash:not\(\.bl-fonts\) \.bl-row \{ opacity: 0; animation: bl-late 0s 3s forwards; \}/);
    expect(readFileSync("public/boot-splash.js", "utf8")).toMatch(/document\.fonts\.load\("600 15px Cinzel"/);
  });
});

describe("the title is text: the game's name in Cinzel, one drawing on the splash, the loading screens and the landing", () => {
  it("names the game - Hero Chronicles - as text, in Cinzel, in the page's title too", () => {
    const doc = new DOMParser().parseFromString(TITLE_SVG, "image/svg+xml");
    const text = doc.querySelector("text")!;
    expect(text.textContent).toBe(TITLE_TEXT);
    expect(TITLE_TEXT).toBe("HERO CHRONICLES");
    expect(text.getAttribute("font-family")).toMatch(/^Cinzel\b/);
    expect(TITLE_FONT).toMatch(new RegExp(`^${text.getAttribute("font-weight")} ${text.getAttribute("font-size")}px Cinzel$`));
    expect(doc.documentElement.getAttribute("aria-label")).toBe("Hero Chronicles");
    // no picture of a name anywhere in it
    expect(TITLE_SVG).not.toMatch(/<image|\.png|\.webp|href=/);
    expect(new DOMParser().parseFromString(html(), "text/html").title).toBe("Hero Chronicles");
  });

  it("the splash carries the very markup the landing and the loading screen draw", () => {
    // the markup as a parser leaves it (an empty <stop/> comes back as <stop></stop>)
    const parsed = (markup: string) => { const d = document.createElement("div"); d.innerHTML = markup; return d.innerHTML; };
    const drawn = parsed(TITLE_SVG);
    expect(html()).toContain(`<div class="bl-title">${TITLE_SVG}</div>`);
    expect(splash().querySelector(".bl-title")!.innerHTML).toBe(drawn);
    const { container } = render(Landing, { props: { stats: null, onPlay: () => {} } });
    expect(container.querySelector("h1.title")!.innerHTML.replace(/<!---->/g, "")).toBe(drawn);
    const loading = render(Loading, { props: { message: "Loading…", progress: 0.3 } }).container;
    expect(loading.querySelector(".bl-title")!.innerHTML.replace(/<!---->/g, "")).toBe(drawn);
  });

  it("stands in the box the title picture had, at the same size on the splash and the landing - the handover does not move it", () => {
    expect(TITLE_SVG).toMatch(/^<svg class="hc-title" viewBox="0 0 1028 131" width="1028" height="131"/);
    const landing = readFileSync("src/lib/Landing.svelte", "utf8");
    const rule = (css: string, sel: string) => css.match(new RegExp(`${sel.replace(/[.()]/g, "\\$&")} \\{([^}]*)\\}`))?.[1]?.replace(/\s+/g, " ").trim();
    const splashSvg = rule(style(), ".bl-title svg")!;
    const landingSvg = rule(landing, ".title :global(svg)")!;
    for (const part of ["width: min(calc(var(--u) * 960), 100%);", "height: auto;", "max-height: 100%;",
      "filter: drop-shadow(0 3px 6px rgba(0, 0, 0, .55)) drop-shadow(0 0 10px rgba(0, 0, 0, .35));"]) {
      expect(splashSvg, part).toContain(part);
      expect(landingSvg, part).toContain(part);
    }
    // the boxes they stand in are one rule, under a menu line of one height
    expect(rule(landing, ".title")).toContain(rule(style(), ".bl-title")!.replace(" }", ""));
    expect(rule(style(), ".bl-nav")).toContain("height: calc(var(--nav-f) * 1.4);");
    expect(rule(landing, ".top")).toContain("height: calc(var(--nav-f) * 1.4);");
  });

  it("waits for its face on the splash (boot-splash.js) and shows anyway after 3 s", () => {
    expect(style()).toMatch(/\.bl-title svg \{[^}]*opacity: 0;[^}]*animation: bl-late 0s 3s forwards;/);
    expect(style()).toContain(".bl-title.in svg { opacity: 1; }");
    const js = readFileSync("public/boot-splash.js", "utf8");
    expect(js).toMatch(/title\.classList\.add\("in"\)/);
    expect(js).not.toMatch(/bl-title img/);
  });
});

describe("the landing and the loading screens draw the files the splash drew", () => {
  it("they take the splash's picked plate - no second pick, no second download on the phone's stage", async () => {
    const { forgetSplashPicked } = await import("./bootLook");
    forgetSplashPicked();
    const s = document.createElement("div");
    s.id = "boot-splash";
    s.innerHTML = '<img class="bl-plate">';
    document.body.appendChild(s);
    // a pick only the splash's own <picture> could have made on that screen
    Object.defineProperty(s.querySelector("img.bl-plate")!, "currentSrc", { value: "http://x.test/landing/v2/plate-1280.webp" });
    try {
      const landing = render(Landing, { props: { stats: null, onPlay: () => {} } }).container;
      expect(landing.querySelector("img.plate")!.getAttribute("src")).toBe("http://x.test/landing/v2/plate-1280.webp");
      expect(landing.querySelector("img.plate")!.closest("picture")!.querySelector("source")).toBeNull();
      s.remove(); // later screens, the splash long gone, still draw them
      const loading = render(Loading, { props: { message: "Entering battle…", progress: 0.3 } }).container;
      expect(loading.querySelector("img.bl-plate")!.getAttribute("src")).toBe("http://x.test/landing/v2/plate-1280.webp");
      expect(loading.querySelector(".bl-scene source")).toBeNull();
    } finally {
      s.remove();
      forgetSplashPicked();
    }
  });
});

describe("the WebGL mist starts after the first contentful paint", () => {
  it("not before the paint entry is there, and at once (a task later) after it", async () => {
    vi.useFakeTimers();
    let observer: ((l: { getEntriesByName: (n: string) => unknown[] }) => void) | null = null;
    const PO = vi.fn(function (this: object, cb: typeof observer) { observer = cb; return { observe() {}, disconnect() {} }; });
    vi.stubGlobal("PerformanceObserver", PO);
    const spy = vi.spyOn(performance, "getEntriesByName").mockReturnValue([]);
    try {
      const { afterFirstPaint, FALLBACK_MS } = await import("./bootMist");
      const go = vi.fn();
      afterFirstPaint(go);
      vi.advanceTimersByTime(FALLBACK_MS - 100);
      expect(go).not.toHaveBeenCalled();
      observer!({ getEntriesByName: (n) => (n === "first-contentful-paint" ? [{}] : []) });
      expect(go).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(go).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(FALLBACK_MS);
      expect(go).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
});

describe("the mist starts once per splash, with no handle on window", () => {
  it("the mark is on the splash: a second start finds it, a page with no splash starts nothing", async () => {
    vi.useFakeTimers();
    try {
      const { startOnce, STARTED_ATTR } = await import("./bootMist");
      const doc = document.implementation.createHTMLDocument("t");
      expect(startOnce(doc)).toBe(false);
      const s = doc.createElement("div");
      s.id = "boot-splash";
      doc.body.appendChild(s);
      expect(startOnce(doc)).toBe(true);
      expect(s.hasAttribute(STARTED_ATTR)).toBe(true);
      expect(startOnce(doc)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("the module sets nothing on window - a release build refuses window.__x (web/devOnlyModules.ts), as it did __bootMistRan from test.11 to test.14", () => {
    // the TypeScript source, cast included: `(window as {...}).__x = ` is what the bundle prints as `window.__x=`
    expect(readFileSync("src/lib/boot/bootMist.ts", "utf8")).not.toMatch(/\bwindow\b[^;\n]*\.__[A-Za-z0-9_$]+\s*=(?!=)/);
  });
});

describe("the look is cut from its own box", () => {
  it("no window unit outside the phone's stage rule: in the fight's box and the map's rectangle it is the same screen (battlePort.css needs no copy)", () => {
    const own = style()
      .replace(/@media \(hover: none\) and \(pointer: coarse\) \{[\s\S]*?\n {6}\}/, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    expect(own).not.toMatch(/\d(vw|vh|dvh)\b/);
    expect(style()).toMatch(/\.bl \{[^}]*container-type: size;/);
  });
});
