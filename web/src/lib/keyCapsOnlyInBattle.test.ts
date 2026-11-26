/**
 * Outside a fight no key is shown (the developer, 2026-10-29; the houses,
 * closes and continues lost theirs on 2026-10-17): no key cap, no line of
 * keys, no "Tab next ..." hint on any screen or window of the village, the
 * Shop, Heroes, Adventure or the Arena. The keys themselves still work -
 * hotkeys.ts and each window's own handler, held by their own tests. The
 * battle's HUD keeps its caps (the skill slots' 1 / 2 / 3, Tab, Space, A, L,
 * Esc and AUTO's A).
 *
 * Two halves. The screens are rendered on the PC layout - the only layout a
 * cap was ever drawn on (ui/Kbd.svelte) - and read for a <kbd>; the battle's
 * HUD is rendered the same way and must still draw its caps, so a test that
 * cannot see a cap at all fails there. Then every .svelte source is read:
 * only the battle's HUD may draw a key, so a cap added to any other file fails
 * here before a screen test would have to know about it.
 *
 * The same scan holds that the launch event draws no notice over the
 * village's top centre (the developer, 2026-10-29): the Event button's LIVE tag
 * stays, the "LIVE / Champion's Trial / PLAY" pill does not.
 *
 * The scan reads the source tree ONCE, in a `beforeAll` with its own deadline
 * (a test never measures the machine).
 */
import { render, fireEvent } from "@testing-library/svelte";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import HomeButton from "./ui/HomeButton.svelte";
import Modal from "./ui/Modal.svelte";
import Window from "./Window.svelte";
import PcHud from "./PcHud.svelte";
import ArenaModes from "./ArenaModes.svelte";
import MatchResult from "./arena/MatchResult.svelte";
import PcBattleHud from "./combat/PcBattleHud.svelte";
import { installPcLayout, PC_QUERY } from "./pcLayout";
import type { AccountView } from "./api";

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

let stopPc: () => void = () => {};
const pc = (on: boolean) => {
  stopPc();
  const mq = { matches: on, addEventListener() {}, removeEventListener() {} };
  stopPc = installPcLayout(document, { matchMedia: (q: string) => (q === PC_QUERY ? mq : { matches: false }) } as never);
};
afterEach(() => pc(false));

const account = {
  id: "me", name: "Me", gold: 500, energy: 60, energyCap: 120, playerLevel: 3, playerXp: 0,
  playerXpPerLevel: 100, playerMaxLevel: 50, pvpRating: 200, heroes: [], activeTeam: [], defenseTeam: [], badges: {},
  event: { name: "Champion's Trial", endsAt: 0 },
} as unknown as AccountView;
const caps = (c: HTMLElement) => [...c.querySelectorAll("kbd")].map((k) => k.textContent);

/** A key named on its own, as a cap or a bracket draws it: "H", "Esc", "[Tab]". */
const BARE_KEY = /^\[?(Esc|Tab|Enter|Space|Shift|Ctrl|Alt|[A-Z])\]?$/;
/** A key named inside a line of text: "Press Enter", "(Esc)", "[H] Heroes", "Tab next hero". */
const KEY_HINT = /\[(Esc|Tab|Enter|Space|[A-Z])\]|\b[Pp]ress\s+(Esc|Tab|Enter|Space|[A-Z])\b|\((Esc|Tab|Enter|Space|[A-Z])\)|\bTab next\b/;
/**
 * Every key label a rendered screen shows, whatever draws it - not only a
 * <kbd>: a span or a div holding a bare key, a hint in a line of text, or one
 * in a tooltip or an aria-label.
 */
const keyLabels = (c: HTMLElement): string[] => {
  const found = caps(c).map((k) => `kbd ${k}`);
  for (const el of c.querySelectorAll("*")) {
    if (el.tagName === "KBD") continue;
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
    if (own && (BARE_KEY.test(own) || KEY_HINT.test(own))) found.push(`text ${own}`);
    for (const a of ["title", "aria-label", "aria-keyshortcuts"]) {
      const v = el.getAttribute(a);
      if (v && (a === "aria-keyshortcuts" || KEY_HINT.test(v))) found.push(`${a} ${v}`);
    }
  }
  return found;
};

describe("outside a fight, on the PC layout", () => {
  it("the village HUD draws no key: not on its menu or the ADVENTURE tapestry", () => {
    pc(true);
    const { container } = render(PcHud, { account, onNav: () => {}, onClose: () => {} });
    expect(container.querySelector(".tapestry"), "the tapestry is drawn").not.toBeNull();
    expect(keyLabels(container)).toEqual([]);
  });

  it("the village HUD beside an open window draws none either", () => {
    pc(true);
    const { container } = render(PcHud, { account, activeTab: "shop", onNav: () => {}, onClose: () => {} });
    expect(keyLabels(container)).toEqual([]);
  });

  it("the Event button keeps its LIVE tag while the event runs - the one sign left of it", () => {
    pc(true);
    const { container } = render(PcHud, { account, onNav: () => {}, onClose: () => {} });
    const event = [...container.querySelectorAll(".pcnav .item")].find((b) => b.textContent?.includes("Event"))!;
    expect(event.querySelector(".live")?.textContent).toBe("LIVE");
  });

  it("a house, a Modal and the generic Window draw none, and the house still closes", async () => {
    pc(true);
    const onclick = vi.fn();
    const house = render(HomeButton, { x: 0, y: 0, size: 52, onclick });
    expect(keyLabels(house.container)).toEqual([]);
    await fireEvent.click(house.container.querySelector('[aria-label="Back to the village"]')!);
    expect(onclick).toHaveBeenCalledOnce();
    expect(keyLabels(render(Modal, { width: 400, height: 300, title: "PROFILE", onClose: () => {} }).container)).toEqual([]);
    expect(keyLabels(render(Window, { title: "Shop", account, onClose: () => {} }).container)).toEqual([]);
  });

  it("the Arena's modes and the match result draw none", () => {
    pc(true);
    const difficulties = [{ id: "easy", label: "Easy", levelScale: 0.8, aiAccuracy: 0.5, reward: { gold: 40, playerXp: 10 } }] as never;
    const modes = render(ArenaModes, {
      account, difficulties, onCasual: () => {}, onQueue: () => {}, onLeaveQueue: () => {}, onClose: () => {},
    });
    expect(keyLabels(modes.container)).toEqual([]);
    const result = { title: "VICTORY", outcome: "win" as const, rows: [{ label: "Elo", value: "200 → 217" }] };
    expect(keyLabels(render(MatchResult, { result, onExit: () => {} }).container)).toEqual([]);
  });
});

describe("in a fight, on the PC layout", () => {
  const hud = (over: Record<string, unknown> = {}) => render(PcBattleHud, {
    order: [{ id: "ally-0", name: "Knight", side: "ally" as const, portrait: null }, { id: "enemy-0", name: "Witch", side: "enemy" as const, portrait: null }],
    skills: [], autoUnlocked: true, autoActive: false, speed: 1, log: [], targetName: "Witch",
    onSkill: () => {}, onAuto: () => {}, onSpeed: () => {}, ...over,
  });

  it("the battle's HUD keeps its caps: skills, Tab, Space, Auto, Log, Esc", () => {
    pc(true);
    const drawn = new Set(caps(hud().container));
    for (const k of ["1", "2", "3", "Tab", "Space", "A", "L", "Esc"]) expect(drawn, k).toContain(k);
    // the reader the screens above are held by sees them too
    expect(keyLabels(hud().container)).toContain("kbd Esc");
  });

  it("and draws none off the PC layout, as before", () => {
    pc(false);
    expect(caps(hud().container)).toEqual([]);
  });
});

describe("the source tree", () => {
  /** The one file allowed to draw a key: the battle's HUD. */
  const BATTLE = "lib/combat/PcBattleHud.svelte";
  /** A fight's own files: its HUDs and scenes may name a key (the battle draws its caps). */
  const IN_FIGHT = (f: string) => f.startsWith("lib/combat/") || f === "lib/Battle.svelte";
  /** Sprite Lab, the developer's own tool: its H / E badges mark hero and enemy rows, not keys. */
  const DEV_TOOL = new Set(["lib/SpriteLab.svelte"]);
  const sourceFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    return e.isDirectory() ? sourceFiles(p) : /\.(svelte|js|ts)$/.test(e.name) && !/\.test\./.test(e.name) ? [p] : [];
  });
  const src = resolve(process.cwd(), "src");
  /** Every .svelte file under src, path relative to it -> its text: read once for every test. */
  const sources = new Map<string, string>();
  /** Every .js / .ts file under src but the tests: the Phaser scenes draw their labels there. */
  const scripts = new Map<string, string>();
  beforeAll(() => {
    for (const f of sourceFiles(src)) {
      const rel = relative(src, f).replace(/\\/g, "/");
      (rel.endsWith(".svelte") ? sources : scripts).set(rel, readFileSync(f, "utf8"));
    }
  }, 60_000);
  /** A component's markup: its script, style and comments taken out - what it shows. */
  const markup = (text: string) =>
    text.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "").replace(/<!--[\s\S]*?-->/g, "");

  it("draws a key cap in the battle's HUD only", () => {
    expect(sources.size, "the scan read the source tree").toBeGreaterThan(50);
    const drawing = [...sources]
      .filter(([f, text]) => f !== "lib/ui/Kbd.svelte" && /<Kbd\b|<kbd\b|import Kbd\b/.test(text))
      .map(([f]) => f);
    expect(drawing).toEqual([BATTLE]);
  });

  it("puts no notice of the event over the village's top centre", () => {
    const app = sources.get("App.svelte")!;
    expect(app, "App.svelte was read").toBeDefined();
    expect([...sources.keys()].filter((f) => /EventNotice/.test(f))).toEqual([]);
    expect(app).not.toMatch(/EventNotice|evnotice/);
  });

  it("writes no key into the markup of anything outside a fight: no [H], no Press Enter, no lone Esc", () => {
    const named = new RegExp([
      KEY_HINT.source,
      String.raw`>\s*(Esc|Tab|Enter|Space)\s*<`,
      // a lone letter is no key here: GearSelector's "X" is "no stats", not a key
      String.raw`\b(text|label)="(Esc|Tab|Enter|Space)"`,
      String.raw`\btitle="[^"]*\((Esc|Tab|Enter|Space|[A-Z])\)`,
    ].join("|"));
    const lines = [...sources].filter(([f]) => !IN_FIGHT(f) && !DEV_TOOL.has(f))
      .flatMap(([f, text]) => markup(text).split("\n").filter((l) => named.test(l)).map((l) => `${f}: ${l.trim()}`));
    expect(lines).toEqual([]);
  });

  it("draws no key on a canvas outside a fight: every label a Phaser scene spells out there", () => {
    // `add.text(x, y, "LABEL"` and `setText("LABEL")`; one built from data (a count, a name) is never a key
    const call = /(?:\.add\.text\([^,()]+,[^,()]+,|\.setText\()\s*(["'`])((?:(?!\1).)*)\1/g;
    const labels = [...sources, ...scripts].filter(([f]) => !IN_FIGHT(f))
      .flatMap(([f, text]) => [...text.matchAll(call)].map((m) => ({ f, label: m[2]! })));
    // the village scene's own plates were read: the list is the real one
    expect(labels.filter((l) => l.f === "lib/VillageScene.svelte").map((l) => l.label)).toEqual(["SUMMON", "SACRIFICE", "UPGRADE"]);
    expect(labels.filter((l) => BARE_KEY.test(l.label.trim()) || KEY_HINT.test(l.label))).toEqual([]);
  });
});
