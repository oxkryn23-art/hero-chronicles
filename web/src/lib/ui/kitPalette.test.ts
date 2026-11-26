/**
 * The PC look is smoked glass (the developer's pick of 2026-11-09, proposal D), nearly opaque since his call of
 * 2026-11-11 (it was too see-through to read): the windows, their buttons, panels, slots, tooltips and the PC bar
 * and menu are navy at 92-96 % over a darker, blurred scene, framed in one pale line; the text reads
 * at WCAG AA over the brightest thing that can be behind it, and neither the old palette (the grey obsidian button,
 * the old gold frame, the old slots and tooltips) nor the navy-and-brass look of the day before is left anywhere in
 * the client's sources.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8").replace(/\r\n/g, "\n");

function rootProps(css: string): Map<string, string> {
  const m = new Map<string, string>();
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const block of clean.matchAll(/:root\s*\{([^}]*)\}/g)) {
    for (const x of block[1]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) m.set(x[1]!, x[2]!.replace(/\s+/g, " ").trim());
  }
  return m;
}
const VARS = new Map([...rootProps(read("app.css")), ...rootProps(read("lib/ui/pcKit.css"))]);
const resolve = (t: string): string => { let s = t, prev = ""; while (s !== prev) { prev = s; s = s.replace(/var\((--[\w-]+)\)/g, (a, n: string) => VARS.get(n) ?? a); } return s; };

type RGBA = [number, number, number, number];
function colors(c: string): RGBA[] {
  const out: RGBA[] = [];
  for (const m of c.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b|rgba?\(([^)]+)\)/gi)) {
    if (m[1]) { const h = m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1]; out.push([parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1]); }
    else { const p = m[2]!.split(",").map((x) => Number(x.trim())); out.push([p[0]!, p[1]!, p[2]!, p[3] ?? 1]); }
  }
  return out;
}
const tok = (n: string) => colors(resolve(VARS.get(n) ?? ""));
function hsl([r, g, b]: RGBA): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255], mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2, d = mx - mn;
  if (d === 0) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [(h * 60 + 360) % 360, s * 100, l * 100];
}
const over = (t: RGBA, u: RGBA): RGBA => [t[0] * t[3] + u[0] * (1 - t[3]), t[1] * t[3] + u[1] * (1 - t[3]), t[2] * t[3] + u[2] * (1 - t[3]), 1];
const lum = ([r, g, b]: RGBA) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a: RGBA, b: RGBA) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };

describe("smoked glass", () => {
  it("the window, its button, panels, slots, tooltips, cards and the bar's veil and chips are nearly opaque navy", () => {
    for (const n of ["--ob-win", "--obsidian-fill", "--hud-chip", "--hud-veil", "--ob-slot", "--ob-panel", "--ob-frame-inner", "--ob-glass", "--ob-tip"]) {
      for (const c of tok(n)) {
        const [h, s] = hsl(c);
        expect(h, `${n} hue`).toBeGreaterThanOrEqual(210); expect(h, `${n} hue`).toBeLessThanOrEqual(225);
        expect(s, `${n} saturation`).toBeGreaterThan(25);
        expect(c[3], `${n} alpha`).toBeGreaterThanOrEqual(0.92); expect(c[3], `${n} alpha`).toBeLessThanOrEqual(0.96);
      }
    }
  });
  it("the fight's canvas windows and buttons and the summon result's plate are as opaque as the DOM's", () => {
    const hud = read("lib/combat/CombatHudScene.js");
    const win = /const KIT_WIN = \{[^}]*alpha: ([\d.]+)/.exec(hud)!;
    const btn = /const OBSIDIAN = \{[^}]*topA: ([\d.]+), bottomA: ([\d.]+)/.exec(hud)!;
    const plate = /fillGradientStyle\(0x283650, 0x283650, 0x101828, 0x101828, ([\d.]+), [\d.]+, ([\d.]+), [\d.]+\)/.exec(read("lib/summon/SummonResultScene.js"))!;
    for (const a of [win[1], btn[1], btn[2], plate[1], plate[2]].map(Number)) {
      expect(a).toBeGreaterThanOrEqual(0.92); expect(a).toBeLessThanOrEqual(0.96);
    }
  });
  it("every frame and edge line is one pale line, never gold or brass", () => {
    for (const n of ["--ob-frame-gold", "--obsidian-line", "--hud-edge", "--ob-line2", "--ob-line"]) {
      const c = tok(n)[0]!;
      expect(hsl(c)[2], `${n} lightness`).toBeGreaterThan(85);
      expect(c[3], `${n} alpha`).toBeLessThan(0.6);
    }
  });
  it("what lies behind a window is blurred at least 14 px and darkened to half", () => {
    const f = VARS.get("--ob-behind")!;
    expect(Number(/blur\(([\d.]+)px\)/.exec(f)![1])).toBeGreaterThanOrEqual(14);
    expect(Number(/brightness\(([\d.]+)\)/.exec(f)![1])).toBeLessThanOrEqual(0.5);
  });
});

describe("text reads at WCAG AA (4.5:1) on every stop of what it stands on", () => {
  // a window lies on its layer's blur, darkened by --ob-behind (white at most times that); the bar's veil is taken
  // over a plain white picture, so the number holds for any picture swapped in
  const b = Number(/brightness\(([\d.]+)\)/.exec(VARS.get("--ob-behind")!)![1]);
  const behind = over(tok("--ob-behind-tint")[0]!, [255 * b, 255 * b, 255 * b, 1]);
  const white: RGBA = [255, 255, 255, 1];
  const PAIRS: [string, string, RGBA][] = [
    ["--ob-ink", "--ob-win", behind], ["--ob-muted", "--ob-win", behind], ["--ob-title", "--ob-win", behind], ["--ob-head", "--ob-win", behind],
    ["--ob-tab", "--ob-win", behind], ["--ob-tab-on", "--ob-win", behind], ["--ob-ink", "--ob-tip", behind], ["--ob-ink", "--ob-glass", white],
    ["--obsidian-ink", "--obsidian-fill", behind], ["--hud-item", "--hud-veil", white], ["--hud-name", "--hud-veil", white], ["--ob-muted", "--hud-veil", white],
    ["--hud-label", "--hud-chip", white], ["--hud-value", "--hud-chip", white],
  ];
  it.each(PAIRS)("%s on %s", (fg, bg, under) => {
    const base = bg === "--hud-chip" ? over(tok("--hud-veil")[0]!, under) : under;
    const f = tok(fg)[0]!;
    for (const stop of tok(bg).map((c) => over(c, base))) expect(ratio(over(f, stop), stop)).toBeGreaterThanOrEqual(4.5);
  });
});

describe("the old palette is nowhere left", () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(svelte|css|ts|js)$/.test(n) && !/\.test\.ts$/.test(n)) files.push(p); } };
  walk(SRC);
  // the grey obsidian, the old gold frame and line, the old slots, tooltips and window gradients, and the navy and
  // brass of the look that stood one day (7e150451)
  const OLD = /#2a2c36|#17181f|#0b0c11|0x2a2c36|0x0b0c11|#8a6a32|0x8a6a32|#c79a4e|0xc79a4e|#111a2e|#0a1222|#0a1424|#060d18|rgba\(4, ?9, ?19|rgba\(5, ?10, ?21|#0c1a33|#081327|#9a7638|0x9a7638|#b48a45|0xb48a45|#1a2f52|0x1a2f52|#10213e|#0a172d|0x0a172d|#6e5428|data-theme|hc_theme/i;
  // the tapestry's own cloth and the level arrow's metal are painted art, not the kit
  const ALLOWED = [/AdventureTapestry\.svelte/, /LevelArrow\.svelte.*stop-color="#8a6a32"/];
  it("in no source file of the client", () => {
    const found: string[] = [];
    for (const f of files) {
      readFileSync(f, "utf8").split(/\r?\n/).forEach((line, i) => {
        const where = `${relative(SRC, f).replace(/\\/g, "/")}:${i + 1}: ${line.trim()}`;
        if (OLD.test(line) && !ALLOWED.some((a) => a.test(where))) found.push(where.slice(0, 160));
      });
    }
    expect(found).toEqual([]);
  });
});
