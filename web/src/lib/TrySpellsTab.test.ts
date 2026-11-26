/**
 * Sprite Lab's Try Spells tab (TrySpells.svelte): picking a caster, a spell
 * and a target by clicking, and the cast reaching the real battle.
 *
 * The real TrySpells.svelte and the real Battle.svelte inside it, with a
 * stand-in Phaser (as spellVfxInBattle.test.ts): the scene keeps the units
 * the battle hands it, answers where each one stands, and writes down what it
 * is asked to play - so the click targets exist and a cast can be seen
 * reaching the stage.
 */
import { render, waitFor, fireEvent } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeAll } from "vitest";

const calls: { method: string; args: unknown[] }[] = [];

function fakeScene(): unknown {
  const target: Record<string, unknown> = {
    sprites: new Map(),
    lastUnits: [] as { id: string }[],
    syncUnits(list: { id: string }[]) { target.lastUnits = list; calls.push({ method: "syncUnits", args: [list] }); },
    _slot(id: string) {
      const i = (target.lastUnits as { id: string }[]).findIndex((u) => u.id === id);
      if (i < 0) return null;
      const ally = id.startsWith("ally");
      const x = 200 + (i % 4) * 300, footY = ally ? 900 : 500;
      return { x, gx: x, footY, bodyY: footY - 75, bodyH: 150, k: 1, depth: footY };
    },
  };
  return new Proxy(target, {
    get(t, key) {
      if (key in t) return t[key as string];
      if (typeof key !== "string") return undefined;
      return (...args: unknown[]) => { calls.push({ method: key, args }); };
    },
  });
}

vi.mock("phaser", () => {
  const scenes = new Map<string, unknown>();
  class Game {
    isBooted = true;
    events = { once: () => {}, on: () => {}, off: () => {} };
    scale = { resize: () => {}, on: () => {} };
    canvas = document.createElement("canvas");
    scene = { add: (key: string) => { scenes.set(key, fakeScene()); }, getScene: (key: string) => scenes.get(key) ?? null };
    destroy() {}
  }
  const Phaser = { Game, AUTO: 0, WEBGL: 2, Scale: { RESIZE: 3, NO_CENTER: 0, CENTER_BOTH: 1, FIT: 3 } };
  return { default: Phaser, ...Phaser };
});
vi.mock("./combat/BattleSpriteScene.js", () => ({ BattleSpriteScene: class {} }));
const plays: { cue: string; opts: { speed?: number; fixedPitch?: boolean } }[] = [];
vi.mock("./audio", async (orig) => ({
  ...(await orig<typeof import("./audio")>()),
  play: (cue: string, opts = {}) => {
    plays.push({ cue, opts });
    return { duration: 1, stop: () => {}, fadeOut: () => {} };
  },
}));

beforeAll(() => {
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
    if (type === "webgl" || type === "experimental-webgl") return { getExtension: () => ({ loseContext: () => {} }) } as never;
    return (real as (...a: unknown[]) => unknown).call(this, type, ...rest) as never;
  } as typeof HTMLCanvasElement.prototype.getContext;
});

const { default: TrySpells } = await import("./TrySpells.svelte");
const { heroesMatching, pickableHeroes } = await import("./trySpells");
const { HUD_Z } = await import("./combat/hudLayers");
const { hasSheet } = await import("./heroAnims");
const { DEFAULT_CONFIG } = await import("../../../src/game/config");

const box = (c: HTMLElement, id: string) => c.querySelector<HTMLButtonElement>(`.tsbox[data-unit-id="${id}"]`)!;
const button = (c: HTMLElement, text: string) => [...c.querySelectorAll<HTMLButtonElement>(".tspanel button")].find((b) => b.textContent!.trim().startsWith(text))!;
const swingsOf = (id: string) => calls.filter((c) => c.method === "playSwing" && c.args[0] === id);

describe("Try Spells: pick, aim, cast", () => {
  it("a click on a body picks the caster; a spell waits for its target; the target's click casts it on the stage", async () => {
    const { container } = render(TrySpells, { props: { onBack: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".tsbox").length).toBe(8), { timeout: 20000 }); // 1-1: four a side
    await fireEvent.click(box(container, "ally-0"));
    await waitFor(() => expect(container.querySelector(".tspanel .who")!.textContent).toContain("Mesna"));
    expect(container.querySelector(".ring.sel"), "the caster's gold ring").not.toBeNull();

    await fireEvent.click(button(container, "1."));
    expect(container.querySelector(".tsbar .hint")!.textContent).toContain("Click a target");
    expect(box(container, "enemy-1").classList.contains("reachable")).toBe(true);
    expect(box(container, "ally-1").classList.contains("blocked"), "an axe cannot be aimed at a friend").toBe(true);
    await fireEvent.click(box(container, "ally-1"));
    expect(container.querySelector(".ring.tgt"), "nothing cast at a friend").toBeNull();

    await fireEvent.click(box(container, "enemy-1"));
    expect(container.querySelector('.ring.tgt'), "the target's red ring").not.toBeNull();
    // the battle plays the cast: the caster swings on the stage
    await waitFor(() => expect(swingsOf("ally-0").length).toBeGreaterThan(0), { timeout: 20000 });
  }, 60000);

  it("a spell for a whole side casts at once and rings everyone it reaches", async () => {
    calls.length = 0;
    const { container } = render(TrySpells, { props: { onBack: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".tsbox").length).toBe(8), { timeout: 20000 }); // 1-1: four a side
    await fireEvent.click(box(container, "ally-1")); // Lena
    await waitFor(() => expect(container.querySelector(".tspanel")).not.toBeNull());
    await fireEvent.click(button(container, "2.")); // Healing Light, every ally
    await waitFor(() => expect(container.querySelectorAll(".ring.tgt").length).toBe(4));
  }, 60000);

  // 2026-10-07: the HUD's 3x button sat over ally slot 1 and took the click meant for the fighter
  it("the fighter boxes stack over the battle HUD and its buttons; the caster's panel over them, the bar over all", async () => {
    const { container } = render(TrySpells, { props: { onBack: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".tsbox").length).toBe(8), { timeout: 20000 });
    const z = (el: Element | null) => Number((el as HTMLElement | null)?.style.zIndex);
    const hud = document.querySelector(".combathudlayer");
    expect(hud, "the battle's HUD is on the page").not.toBeNull();
    expect(z(hud)).toBe(HUD_Z.layer);
    const boxes = z(container.querySelector(".tsboxes"));
    expect(boxes, "over the HUD's own buttons").toBeGreaterThan(HUD_Z.hotzone);
    for (const zone of document.querySelectorAll(".hotzone")) expect(z(zone)).toBeLessThan(boxes);
    await fireEvent.click(box(container, "ally-0"));
    await waitFor(() => expect(container.querySelector(".tspanel")).not.toBeNull());
    expect(z(container.querySelector(".tspanel")), "the panel over the boxes").toBeGreaterThan(boxes);
    expect(z(container.querySelector(".tsbar")), "the bar over everything").toBeGreaterThan(z(container.querySelector(".tspanel")));
  }, 60000);

  // the HUD is a Phaser canvas listening on the WINDOW: stacking alone did not stop the 3x button (live, 2026-10-07)
  it("a press on a fighter, its panel or the bar never reaches the window, where the HUD's canvas would take it", async () => {
    const { container } = render(TrySpells, { props: { onBack: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".tsbox").length).toBe(8), { timeout: 20000 });
    let reached = 0;
    const count = () => { reached++; };
    window.addEventListener("mousedown", count);
    window.addEventListener("touchstart", count);
    try {
      await fireEvent.mouseDown(box(container, "ally-0"));
      await fireEvent.touchStart(box(container, "ally-0"));
      await fireEvent.mouseDown(container.querySelector(".tsbar")!);
      await fireEvent.click(box(container, "ally-0"));
      await waitFor(() => expect(container.querySelector(".tspanel")).not.toBeNull());
      await fireEvent.mouseDown(container.querySelector(".tspanel")!);
      expect(reached).toBe(0);
    } finally {
      window.removeEventListener("mousedown", count);
      window.removeEventListener("touchstart", count);
    }
  }, 60000);

  // 2026-10-07: a search narrows the hero pickers by name or element; each keeps its own pick
  it("the hero search narrows every hero picker by name or element, and a picker keeps its pick", async () => {
    const { container } = render(TrySpells, { props: { onBack: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".tsbox").length).toBe(8), { timeout: 20000 });
    const find = container.querySelector<HTMLInputElement>(".tsbar label.find input")!;
    const pickers = () => [...container.querySelectorAll<HTMLSelectElement>(".tsbar label.hero select")];
    const all = pickers()[0]!.options.length;
    await fireEvent.input(find, { target: { value: "ryas" } });
    // the first picker holds Mesna: kept, before what the search finds
    const first = [...pickers()[0]!.options].map((o) => o.value);
    expect(first[0], "its own pick stays").toBe("mesna");
    expect(first.slice(1)).toEqual(heroesMatching(pickableHeroes(hasSheet), "ryas"));
    expect(first.length).toBeLessThan(all);
    expect(pickers()[0]!.value, "still Mesna").toBe("mesna");
    const element = DEFAULT_CONFIG.heroes.ryass!.element;
    await fireEvent.input(find, { target: { value: element.toUpperCase() } });
    const byElement = [...pickers()[1]!.options].map((o) => o.value).slice(1);
    expect(byElement.length).toBeGreaterThan(1);
    expect(byElement.every((id) => DEFAULT_CONFIG.heroes[id]!.element === element || DEFAULT_CONFIG.heroes[id]!.name.toLowerCase().includes(element)), "every one of that element").toBe(true);
    await fireEvent.input(find, { target: { value: "" } });
    expect(pickers()[0]!.options.length, "an empty search finds all").toBe(all);
  }, 60000);

  // 2026-10-06: the place is picked as the world map picks it - region, location, wave
  it("offers the region's locations as the world map does, and a location brings its own fight", async () => {
    calls.length = 0;
    const { container } = render(TrySpells, { props: { onBack: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".tsbox").length).toBe(8), { timeout: 20000 });
    const selects = [...container.querySelectorAll<HTMLSelectElement>(".tsbar select")];
    const where = selects.find((s) => [...s.options].some((o) => o.textContent === "1. Outskirts"))!;
    expect([...where.options].map((o) => o.textContent)).toEqual([
      "1. Outskirts", "2. South", "3. East", "4. Paths", "5. Left Wing", "6. Right Wing", "7. Square", "8. Lord's Grave",
    ]);
    await fireEvent.change(where, { target: { value: "3" } }); // East: nelychbo-2, two monsters on its first wave
    await waitFor(() => expect(container.querySelectorAll(".tsbox").length).toBe(6), { timeout: 20000 });
  }, 60000);

  // 2026-10-06: Immortal and Revive, so a spell can be tried again and again
  it("Immortal keeps a pounded monster at 1 HP; off, it dies; Revive stands it up at full HP", async () => {
    const { container } = render(TrySpells, { props: { onBack: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".tsbox").length).toBe(8), { timeout: 20000 });
    const bar = (text: string) => [...container.querySelectorAll<HTMLElement>(".tsbar label, .tsbar button")].find((e) => e.textContent!.trim() === text)!;
    const pound = async (times: number) => {
      for (let i = 0; i < times; i++) {
        await fireEvent.click(box(container, "ally-0"));
        await fireEvent.click(button(container, "3."));
        await fireEvent.click(box(container, "enemy-0"));
      }
    };
    const enemyPanel = async () => {
      await fireEvent.click(box(container, "enemy-0"));
      return container.querySelector(".tspanel .who small")!.textContent!;
    };
    await fireEvent.click(bar("Immortal").querySelector("input")!);
    await pound(8);
    expect(await enemyPanel(), "Immortal: down to 1 HP, not dead").toMatch(/^1 \/ \d+$/);
    await fireEvent.click(bar("Immortal").querySelector("input")!);
    await pound(1); // at 1 HP, one blow
    expect(await enemyPanel()).toBe("dead");
    await fireEvent.click(bar("Revive"));
    const hp = await enemyPanel();
    const [now, max] = hp.split(" / ").map(Number);
    expect(now, `Revive: ${hp}`).toBe(max);
  }, 60000);

  // 2026-10-06: the toolbar covered the top of the boss bar (Lord's Grave's last wave)
  it("puts the boss bar under its toolbar, not behind it", async () => {
    const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")!;
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get(this: HTMLElement) { return this.classList.contains("tsbar") ? 47 : 0; },
    });
    try {
      const { container } = render(TrySpells, { props: { onBack: () => {} } });
      await waitFor(() => expect(container.querySelector<HTMLElement>(".tsstage")!.style.getPropertyValue("--bossbar-offset")).toBe("47px"));
      expect(container.querySelector(".tsstage .battle"), "the battle sits inside the offset").not.toBeNull();
    } finally {
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", real);
    }
    // ...and the bar takes it, on a screen and on a phone held sideways
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const css = readFileSync(resolve(__dirname, "Battle.svelte"), "utf8");
    expect(css).toMatch(/top: calc\(38px \+ var\(--bossbar-offset, 0px\)\)/);
    expect(css).toMatch(/\.bossbar \{ top: calc\(24px \+ var\(--bossbar-offset, 0px\)\)/);
  }, 60000);

  // 2026-10-08: a forced crit for each spell with a crit take of its own
  it("Mesna's panel offers a CRIT for spells 1 and 3; its cast plays her crit take", async () => {
    const { container } = render(TrySpells, { props: { onBack: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".tsbox").length).toBe(8), { timeout: 20000 });
    await fireEvent.click(box(container, "ally-0")); // Mesna
    await waitFor(() => expect(container.querySelectorAll(".tspanel .crits button").length).toBe(2));
    expect([...container.querySelectorAll(".tspanel .crits button")].map((b) => b.textContent!.trim().split(".")[0])).toEqual(["1", "3"]);
    calls.length = 0;
    const crit3 = [...container.querySelectorAll<HTMLButtonElement>(".tspanel .crits button")][1]!;
    // spell 3: on this fight's seed its own roll would not crit (checked by taking the force away)
    await fireEvent.click(crit3);
    expect(crit3.classList.contains("armed")).toBe(true);
    await fireEvent.click(box(container, "enemy-1"));
    await waitFor(() => expect(swingsOf("ally-0").map((c) => c.args[1])).toContain("spell3_crit"), { timeout: 20000 });
    // and the plain spell after it is not a crit
    await fireEvent.click(box(container, "ally-1"));
    await waitFor(() => expect(container.querySelector(".tspanel .who")!.textContent).not.toContain("Mesna"));
    expect(container.querySelectorAll(".tspanel .crits button").length, "Lena has no crit take").toBe(0);
  }, 60000);

  // 2026-10-06: the hit and dead buttons play the take with its voice
  it("the hit button plays the hit take with the fighter's grunt, taking turns; dead the death take with its cry", async () => {
    const { container } = render(TrySpells, { props: { onBack: () => {} } });
    await waitFor(() => expect(container.querySelectorAll(".tsbox").length).toBe(8), { timeout: 20000 });
    await fireEvent.click(box(container, "ally-0")); // Mesna
    await waitFor(() => expect(button(container, "hit")).toBeTruthy());
    plays.length = 0;
    calls.length = 0;
    await fireEvent.click(button(container, "hit"));
    await fireEvent.click(button(container, "hit"));
    await fireEvent.click(button(container, "dead"));
    expect(calls.filter((c) => c.method === "playSwing" && c.args[1] === "hit").map((c) => c.args[0])).toEqual(["ally-0", "ally-0"]);
    expect(calls.filter((c) => c.method === "playDeath").map((c) => c.args[0])).toEqual(["ally-0"]);
    expect(plays.map((p) => p.cue)).toEqual(["voice.mesna.hit.a", "voice.mesna.hit.c", "voice.mesna.death"]);
    expect(plays.every((p) => p.opts.fixedPitch), "never sped up").toBe(true);
  }, 60000);
});
