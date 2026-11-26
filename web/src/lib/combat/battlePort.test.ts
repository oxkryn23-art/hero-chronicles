import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { afterFight, battleInViewport, battlePortBox, confirmLeave, fightChat, leaveKind, portHudScale, turnRowFit, wholeHudScale } from "./battlePort";
import { fillZone } from "./fieldZone";
import { fieldZone } from "./fieldZone";
import { pcMapRect } from "../pcLayout";
import { projectFigureFeet, projectMap, type OfficialScene } from "../officialScene";

const lib = (f: string) => readFileSync(resolve(__dirname, "..", f), "utf8").replace(/\r\n/g, "\n");
const SIZES: Array<[number, number]> = [[1920, 1080], [1366, 768], [1280, 680], [2560, 1440]];

describe("the box is the map's rectangle", () => {
  it.each(SIZES)("at %ix%i: to the pixel, from the map's own function", (w, h) => {
    expect(battlePortBox(w, h)).toEqual(pcMapRect(w, h));
    expect(battlePortBox(w, h)).toEqual({ left: 220, top: 76, width: w - 220, height: h - 76 });
  });
  it("the map takes its frame from the same constant", () => {
    const layer = lib("MapLayer.svelte");
    expect(layer).toContain("insets={PC_MAP_INSETS}");
    expect(layer).not.toMatch(/insets = \{/);
  });
});

describe("the chat across a fight", () => {
  const chat = (open: boolean) => {
    const c = { isOpen: open, folds: 0, unfolds: 0 };
    return { c, step: fightChat({ open: () => c.isOpen, fold: () => { c.isOpen = false; c.folds++; }, unfold: () => { c.isOpen = true; c.unfolds++; } }) };
  };
  it("folds when the fight begins, and opens again after it if it was open", () => {
    const { c, step } = chat(true);
    step(false); expect(c.isOpen).toBe(true);
    step(true); expect(c.isOpen).toBe(false);
    step(true); expect(c.folds).toBe(1);
    step(false); expect(c.isOpen).toBe(true);
    expect(c.unfolds).toBe(1);
  });
  it("stays folded after the fight if the player had folded it", () => {
    const { c, step } = chat(false);
    step(true); step(false);
    expect(c.isOpen).toBe(false);
    expect(c.folds + c.unfolds).toBe(0);
  });
  it("a press during the fight stands during it, and the state before comes back after", () => {
    const a = chat(false);
    a.step(true); a.c.isOpen = true; a.step(true);
    expect(a.c.isOpen).toBe(true);
    a.step(false); expect(a.c.isOpen).toBe(false);
    const b = chat(true);
    b.step(true); b.c.isOpen = true; b.step(false);
    expect(b.c.isOpen).toBe(true);
  });
  it("World drives it with the fight, through the same fold and open as the player's press", () => {
    const world = lib("World.svelte");
    expect(world).toContain("fightChat({ open: () => chatOpen, fold: minimizeChat, unfold: openChat })");
    expect(world).toContain("acrossFight(f)");
    expect(world).toContain('aria-label="Minimize chat" onclick={minimizeChat}');
  });
});

describe("the fight is the whole-screen fight, with the box for the screen", () => {
  const battle = lib("Battle.svelte");
  it.each(SIZES)("at %ix%i the field fills the rectangle to its edges: as tall as ever, as wide as its shape", (w, h) => {
    const b = battlePortBox(w, h), z = fillZone(b.width, b.height);
    expect(z.left).toBe(0);
    expect(z.top).toBe(0);
    expect(z.scale).toBeCloseTo(b.height / 1080);
    expect(z.width! * z.scale).toBeCloseTo(b.width);
    expect(1080 * z.scale).toBeCloseTo(b.height);
  });
  it("the box's zone in the box, the fitted one everywhere else; the scene's own spots in both", () => {
    // figures on a published scene on heightZone instead (battleZones, arenaPlacement.test.ts)
    expect(battle).toContain("const zones = $derived(battleZones(stageW, stageH, inPort, officialActive));");
    expect(battle).toContain("const zone = $derived(zones.figures);");
    expect(battle).toContain('return base.map((s, i) => applyOfficial(s, officialScene?.heroes.find((f) => f.slot === i), "hero"));');
    expect(battle).not.toMatch(/clearOfChat|coverZone|clearLine/);
  });
  // a figure's place is a share of the field, and only the scene and the map's picture decide it
  it("a figure's place on the field does not depend on the box", () => {
    const scenes = JSON.parse(readFileSync(resolve(__dirname, "../../../../content/officialScenes.json"), "utf8")) as Record<string, OfficialScene>;
    const s = scenes["nelychbo-1-1"]!;
    const map = projectMap(s.cam, 16 / 9, 2000 / 1109);
    const p = projectFigureFeet(s, s.heroes[0]!, 2000 / 1109, map, "hero");
    const onScreen = (w: number, h: number) => {
      const z = fieldZone(w, h);
      return { x: (z.left + (p.leftPct / 100) * 1920 * z.scale - w / 2) / (1920 * z.scale), y: (z.top + (p.topPct / 100) * 1080 * z.scale - h / 2) / (1080 * z.scale) };
    };
    const whole = onScreen(1920, 1080);
    for (const [w, h] of SIZES) {
      const b = battlePortBox(w, h), here = onScreen(b.width, b.height);
      expect(here.x).toBeCloseTo(whole.x, 6);
      expect(here.y).toBeCloseTo(whole.y, 6);
    }
  });
  it.each(SIZES)("at %ix%i a piece of the HUD is as large against the box as against the screen", (w, h) => {
    const b = battlePortBox(w, h), k = portHudScale(w, h, b.width, b.height);
    const share = Math.min(b.width / w, b.height / h);
    expect(k).toBeCloseTo(wholeHudScale(w, h) * share);
    expect(k).toBeGreaterThanOrEqual(0.6);
  });
  it("nothing of the HUD stands in from the box's edges, and a place is the screen's px as a share of the box", () => {
    expect(lib("combat/PcBattleHud.svelte")).not.toMatch(/fieldInset|style:inset/);
    expect(lib("combat/CombatHudScene.svelte")).not.toMatch(/fieldInset|hudOff/);
    expect(battle).toContain("style:--rx={inPort ? stageW / window.innerWidth : undefined} style:--ry={inPort ? stageH / window.innerHeight : undefined}");
  });
  it("the dev row shifts nothing a player sees", () => {
    expect(lib("combat/PcBattleHud.svelte")).toContain('button.hotzone:not([aria-label="instakill"]');
  });
  it("the HUD's offsets scale with it", () => {
    const hud = lib("combat/PcBattleHud.svelte");
    expect(hud).toContain(".pcb.port .tl { top: calc(12px * var(--k)); }");
    expect(hud).toContain(".pcb.port .plate { bottom: calc(10px * var(--ry, 1)); }");
    expect(hud).toContain(".pcb.port .keys { left: calc(18px * var(--rx, 1)); top: calc(110px * var(--ry, 1)); }");
    expect(hud).toContain(".pcb.port .log { top: calc(140px * var(--ry, 1)); }");
    expect(hud).toContain(".pcb.port .ctrl { right: calc(16px * var(--rx, 1)); top: calc(100px * var(--ry, 1)); }");
    // the cards stand under their figures: the chat's button gives way, not they
    expect(hud).toContain("PLATE_W * plate.scale, 8, fieldW, 0)");
    expect(hud).toContain("portChatLift.set(");
    expect(lib("World.svelte")).toContain("style:bottom={fight && $portChatLift ? `${14 + $portChatLift}px` : null}");
    expect(hud).not.toMatch(/portChatBox/);
  });
});

describe("the result", () => {
  const css = readFileSync(resolve(__dirname, "battlePort.css"), "utf8").replace(/\r\n/g, "\n");
  it("stands in the middle of the box: nothing places it elsewhere, and it stays over the figures' whole field", () => {
    expect(lib("ChestReward.svelte")).toContain("position: absolute; inset: 0; z-index: 40;\n    display: flex; align-items: center; justify-content: center;");
    expect(lib("ChestReward.svelte")).toContain("position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);\n    width: 94%; height: 94%;");
    expect(css).not.toMatch(/--result-|\.pvpresultlayer|:has\(/);
    expect(css).not.toMatch(/\.chestreward[^{]*\{[^}]*(inset|[ ;{]left:|[ ;{]top:|width: var)/);
    expect(lib("../App.svelte")).not.toContain("--result-");
  });
});

describe("the flag", () => {
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
  const flagIn = async (mode: string) => {
    vi.stubEnv("MODE", mode);
    vi.resetModules();
    return (await import("../featureFlags")).BATTLE_IN_VIEWPORT;
  };
  it("is on in every build, the release too", async () => {
    expect(await flagIn("release")).toBe(true); // deploy.sh's build, which the official test runs
    expect(await flagIn("production")).toBe(true); // npm run build, the local :8787
    expect(await flagIn("development")).toBe(true);
  });
  it("never applies off the PC layout", () => {
    expect(battleInViewport(false, true)).toBe(false);
    expect(battleInViewport(true, false)).toBe(false);
    expect(battleInViewport(true, true)).toBe(true);
  });
  it("is what the release build is built against", () => {
    const pkg = readFileSync(resolve(__dirname, "../../../package.json"), "utf8");
    expect(pkg).toContain('"build:release": "vite build --mode release"');
  });
});

describe("leaving a fight", () => {
  it("asks only while there is something to forfeit, and never lets the tutorial's go", () => {
    expect(leaveKind({ tutorial: false, finished: false })).toBe("forfeit");
    expect(leaveKind({ tutorial: false, finished: true })).toBe("leave");
    expect(leaveKind({ tutorial: true, finished: false })).toBe("tutorial");
    expect(leaveKind({ tutorial: true, finished: true })).toBe("tutorial");
  });

  const run = async (o: { over?: boolean; settles?: boolean; alive?: boolean }) => {
    let over = !!o.over; const calls: string[] = [];
    await confirmLeave({
      finished: () => over,
      forfeit: async () => { calls.push("forfeit"); if (o.settles !== false) over = true; },
      inFight: () => o.alive !== false,
      go: () => calls.push("go"),
    });
    return calls;
  };
  it("settles first, then goes", async () => { expect(await run({})).toEqual(["forfeit", "go"]); });
  it("forfeits nothing the server has finished", async () => { expect(await run({ over: true })).toEqual(["go"]); });
  it("stays in the fight when the server refused", async () => { expect(await run({ settles: false })).toEqual(["forfeit"]); });
  it("does not go twice when the forfeit found the fight gone", async () => { expect(await run({ alive: false })).toEqual(["forfeit"]); });
});

describe("where a fight goes back to", () => {
  it("the screen it was started from; the tutorial's to the village; an event match to its window", () => {
    expect(afterFight({ tutorial: false, trial: false })).toBe("stay");
    expect(afterFight({ tutorial: true, trial: false })).toBe("village");
    expect(afterFight({ tutorial: false, trial: true })).toBe("event");
  });
});

describe("the turn order in the box", () => {
  const k = 0.6;
  it("keeps clear of the location and the clock at the smallest box, by fewer turns and off-centre", () => {
    const w = 560; // narrower than any window's rectangle today: the row's worst case
    const r = turnRowFit({ w, k, pvp: false, turns: 11, extra: 0 });
    const width = (48 + 22 + 16) * k + r.turns * 54 * k;
    expect(r.centre + width / 2).toBeLessThanOrEqual(w - (18 + 96 + 8 + 130 + 12) * k);
    expect(r.centre - width / 2).toBeGreaterThanOrEqual((18 + 56 + 12) * k);
    expect(r.turns).toBeLessThan(11);
  });
  it("stands in the middle where it is free", () => {
    const w = 2083;
    expect(turnRowFit({ w, k: 1, pvp: false, turns: 11, extra: 0 })).toEqual({ turns: 11, centre: w / 2 });
  });
  it("has more room with the clock alone", () => {
    const small = { w: 768, k, turns: 40, extra: 0 };
    expect(turnRowFit({ ...small, pvp: true }).turns).toBeGreaterThan(turnRowFit({ ...small, pvp: false }).turns);
  });
});

describe("what battlePort.css copies", () => {
  const css = readFileSync(resolve(__dirname, "battlePort.css"), "utf8").replace(/\r\n/g, "\n");
  // the rule in the component, then the box's copy of it: fails when the component changes
  it.each([
    ["ChestReward.svelte", "font-size: clamp(38px, 9vw, 120px)", ".chestreward .victory { font-size: clamp(30px, 9cqw, 120px)"],
    ["ChestReward.svelte", "font-size: clamp(15px, 2.6vw, 30px)", ".chestreward .loc { font-size: clamp(14px, 2.6cqw, 30px)"],
    ["ChestReward.svelte", "width: min(70vw, 52vh)", ".chestreward .chestwrap { width: min(70cqw, 52cqh)"],
    ["ChestReward.svelte", "font-size: clamp(12px, 1.7vw, 16px)", ".chestreward .hint { margin-top: 1cqh; font-size: clamp(12px, 1.7cqw, 16px)"],
    ["LocationIntro.svelte", ".lb { position: absolute; left: 0; right: 0; height: 9.5vh", ".locintro .lb { height: 9.5cqh"],
    ["LocationIntro.svelte", ".lettering { display: block; width: min(37vw, 813px)", ".locintro .lettering { width: min(37cqw, 813px)"],
    ["LocationIntro.svelte", "font: 900 clamp(34px, 5.2vw, 104px)", ".locintro .name { font-size: clamp(28px, 5.2cqw, 104px)"],
    ["LocationIntro.svelte", ".foot { display: flex; align-items: center; gap: 0.6em; margin-top: 0.9em; font-size: clamp(13px, 1.1vw, 22px)", ".locintro .foot { font-size: clamp(12px, 1.1cqw, 22px)"],
  ])("%s: %s", (file, rule, copy) => {
    expect(lib(file)).toContain(rule);
    expect(css).toContain(copy);
  });

  it("is the fight's alone, and the map's cover's: no rule reaches the team select or the Arena's pick", () => {
    expect(css).not.toMatch(/\.(prep|pstart|rp-|tp-|pick)/);
    const rules = css.split("\n").filter((l) => l.startsWith("html."));
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) expect(r.startsWith("html.pc .battleport ") || r.startsWith("html.pc .advwrap .maploading.inrect ")).toBe(true);
  });
  it("draws no frame of its own", () => {
    const box = css.slice(css.indexOf(".battleport {"), css.indexOf("}", css.indexOf(".battleport {")));
    expect(box).not.toMatch(/border|outline|box-shadow|border-radius/);
  });
});
