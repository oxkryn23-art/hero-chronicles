/**
 * THE BATTLE IS NOT SHOWN UNTIL IT IS BUILT.
 *
 * The loading screen over a starting fight used to end two ways: the scene
 * reporting its units drawn, or a 6-second timer, whichever came first. The
 * timer is not evidence of anything, so on any slow or cold load the player
 * was handed a half-built arena — some units missing, the rest standing
 * wherever they were before the layout pass ran. That reads as a bug, and the
 * loading screen exists precisely so it cannot happen.
 *
 * Two things are asserted here, and they need different kinds of test:
 *
 *   1. WHAT "DRAWN" MEANS — exercised against the real scene object. A sheet
 *      arriving is not a unit being on screen: the sprite is created and its
 *      idle started in the same syncUnits pass, after the sheet lands. So the
 *      check asks for all three, and these tests drive the real `_notDrawn`
 *      through each of those states in turn.
 *   2. WHAT THE CEILING DOES — read out of App.svelte, because the timer lives
 *      in that component's instance scope and there is no other way in
 *      (publishReport.test.ts carries the same note). What is asserted is that
 *      a specific SHAPE is gone — `battleWarming = false` inside the timeout —
 *      and that is exactly what a future edit would quietly put back.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, fireEvent } from "@testing-library/svelte";
import { beforeAll, describe, expect, it } from "vitest";
import Loading from "../Loading.svelte";

// The same Phaser-canvas-probe stub BattleSpriteScene.test.ts installs — see
// that file (and CombatHudScene.test.ts before it) for why: Phaser's own
// module-load side effect calls canvas.getContext("2d"), which jsdom answers
// with null.
if (
  typeof HTMLCanvasElement !== "undefined" &&
  !(HTMLCanvasElement.prototype as unknown as { __phaserProbeStub?: boolean }).__phaserProbeStub
) {
  const fakeCtx = {
    fillStyle: "", globalCompositeOperation: "source-over",
    fillRect() {}, drawImage() {}, putImageData() {},
    getImageData() { return { data: new Uint8ClampedArray([10, 20, 30, 127]) }; },
  };
  const orig = HTMLCanvasElement.prototype.getContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HTMLCanvasElement.prototype as any).getContext = function (type: string, opts?: unknown) {
    if (type === "2d") return fakeCtx;
    return orig.call(this, type as never, opts as never);
  };
  (HTMLCanvasElement.prototype as unknown as { __phaserProbeStub: boolean }).__phaserProbeStub = true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let SceneClass: any;
beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  SceneClass = (await import("./BattleSpriteScene.js")).BattleSpriteScene;
  // Phaser is one 7 MB bundle each worker parses again: ~0.5 s idle, and past
  // the default 10 s with the web and root suites running at once.
}, 30_000);

// A scene with none of Phaser booted: `_notDrawn` and `notifyWhenDrawn` touch
// only plain Map/Set fields the constructor makes, which is the same premise
// BattleSpriteScene.test.ts states at length. Nothing here calls syncUnits.
const sceneWith = (units: { id: string; char: string; key: string; dead?: boolean }[]) => {
  const s = new SceneClass();
  s.lastUnits = units;
  return s;
};
const unit = (id: string, char: string, dead = false) => ({ id, char, key: `${char}-idle`, dead });
/** What a created, playing sprite looks like to the check. */
const drawnSprite = () => ({ anims: { currentAnim: { key: "idle" } } });

// The loading ring fills with this (2026-10-03). It used to be Phaser's own
// PROGRESS, which counts finished FILES only and knows nothing of the decode
// and first frame after the last one: the ring sat at a third for most of the
// wait.
describe("how far the fighters are from being on screen", () => {
  it("counts the bytes of a sheet still arriving, per fighter", async () => {
    const s = sceneWith([unit("enemy-0", "witch"), unit("enemy-1", "zombie")]);
    // Phaser's OWN in-flight set - not an array, and not iterable: a for...of
    // over it threw, and took the village's preload down with it (found live).
    const Phaser = (await import("phaser")).default;
    const inflight = new Phaser.Structs.Set();
    inflight.set({ key: "witch-idle", percentComplete: 0.5 });
    s.load = { inflight };
    // witch: 0.8 x half its bytes; zombie: nothing yet
    expect(s._warmFraction(s.lastUnits)).toBeCloseTo((0.8 * 0.5 + 0) / 2);
  });

  it("is short of 1 until every sprite plays its idle, then 1", () => {
    const s = sceneWith([unit("enemy-0", "witch"), unit("enemy-1", "zombie")]);
    s.ready.add("witch-idle"); s.ready.add("zombie-idle");
    s.sprites.set("enemy-0", drawnSprite());
    expect(s._warmFraction(s.lastUnits)).toBeCloseTo((1 + 0.9) / 2);
    s.sprites.set("enemy-1", drawnSprite());
    expect(s._warmFraction(s.lastUnits)).toBe(1);
  });

  it("reports to the holder the moment it asks, not only on the next loader event", () => {
    const s = sceneWith([unit("enemy-0", "witch")]);
    s.ready.add("witch-idle");
    const seen: number[] = [];
    s.notifyWhenDrawn(() => {}, (p: number) => seen.push(p));
    expect(seen[0]).toBeCloseTo(0.9);
  });
});

describe("what counts as drawn", () => {
  it("an empty scene is NOT ready", () => {
    // The `units` prop reads empty for a tick or two right after boot, and
    // reporting ready there reveals an empty arena — the original bug.
    const s = sceneWith([]);
    expect(s._notDrawn([])).toHaveLength(1);
    expect(s._notDrawn([])[0].why).toContain("no units");
  });

  it("a sheet still loading is pending", () => {
    const s = sceneWith([unit("ally-0", "flena")]);
    const p = s._notDrawn(s.lastUnits);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ id: "ally-0", char: "flena", why: "sheet still loading" });
  });

  it("a sheet that ARRIVED is still not a unit on screen", () => {
    // The distinction the old check missed: `ready` was the whole test.
    const s = sceneWith([unit("ally-0", "flena")]);
    s.ready.add("flena-idle");
    expect(s._notDrawn(s.lastUnits)[0].why).toBe("no sprite created yet");
  });

  it("a sprite that is not playing anything is still not on screen", () => {
    const s = sceneWith([unit("ally-0", "flena")]);
    s.ready.add("flena-idle");
    s.sprites.set("ally-0", { anims: { currentAnim: null } });
    expect(s._notDrawn(s.lastUnits)[0].why).toBe("not playing its idle yet");
  });

  it("sheet + sprite + idle = ready", () => {
    const s = sceneWith([unit("ally-0", "flena")]);
    s.ready.add("flena-idle");
    s.sprites.set("ally-0", drawnSprite());
    expect(s._notDrawn(s.lastUnits)).toEqual([]);
  });

  it("ONE unit short still holds the screen", () => {
    const s = sceneWith([unit("ally-0", "flena"), unit("enemy-0", "witch")]);
    s.ready.add("flena-idle");
    s.sprites.set("ally-0", drawnSprite());
    const p = s._notDrawn(s.lastUnits);
    expect(p.map((x: { id: string }) => x.id)).toEqual(["enemy-0"]);
  });

  it("a sheet that FAILED is settled, not waited on for ever", () => {
    // It is never going to arrive; holding the screen would hold it all fight.
    const s = sceneWith([unit("ally-0", "flena")]);
    s.failed.add("flena-idle");
    expect(s._notDrawn(s.lastUnits)).toEqual([]);
  });

  it("a dead unit is settled — it has no idle to play", () => {
    const s = sceneWith([unit("ally-0", "flena", true)]);
    s.ready.add("flena-idle");
    expect(s._notDrawn(s.lastUnits)).toEqual([]);
  });
});

describe("what the scene reports while it waits", () => {
  it("pushes the pending list instead of firing, then fires once ready", () => {
    const s = sceneWith([unit("ally-0", "flena")]);
    const pending: unknown[][] = [];
    let fired = 0;
    s.notifyWhenDrawn(() => { fired++; }, null, (p: unknown[]) => pending.push(p));
    expect(fired).toBe(0);
    expect(pending.at(-1)).toHaveLength(1);

    s.ready.add("flena-idle");
    s.sprites.set("ally-0", drawnSprite());
    s._maybeNotifyDrawn(s.lastUnits);
    expect(fired).toBe(1);

    // and never again, however many more passes run
    s._maybeNotifyDrawn(s.lastUnits);
    expect(fired).toBe(1);
  });

  it("pendingUnits() answers about the list the scene actually holds", () => {
    const s = sceneWith([unit("enemy-0", "witch")]);
    expect(s.pendingUnits()).toHaveLength(1);
    expect(s.pendingUnits()[0].char).toBe("witch");
  });
});

describe("the ceiling reports, it does not reveal", () => {
  // From the working directory, not import.meta.url: vitest does not hand this
  // file a file:// URL (the same note phaserRendering.test.ts carries).
  const app = readFileSync(resolve(process.cwd(), "src", "App.svelte"), "utf8");
  const warm = app.slice(app.indexOf("function beginWarm"), app.indexOf("let error = $state"));

  it("has the warm-up block to read", () => {
    expect(warm.length).toBeGreaterThan(300);
    expect(warm).toContain("WARM_TIMEOUT_MS");
  });

  it("the timeout no longer ends the warm-up", () => {
    // Read the ceiling's own callback BODY and check the flag is not in it.
    // A looser regex over the whole block is not enough: the shape that has to
    // stay gone is any `battleWarming = false` reachable from this timer, and
    // it can be written on a line of its own.
    const from = warm.indexOf("warmTimer = setTimeout(");
    const to = warm.indexOf("}, WARM_TIMEOUT_MS)", from);
    expect(from, "the ceiling's setTimeout").toBeGreaterThan(-1);
    expect(to).toBeGreaterThan(from);
    const body = warm.slice(from, to);
    expect(body).not.toContain("battleWarming");
    expect(body).not.toContain("endWarm");
  });

  it("the scene calls endWarm, which only tells the loading screen to finish", () => {
    const end = app.slice(app.indexOf("function endWarm"), app.indexOf("function warmFinished"));
    expect(end).toContain("warmDone = true");
    expect(end).not.toContain("battleWarming = false");
    expect(app).toContain("onSpritesReady={endWarm}");
  });

  // The developer, 2026-10-12: the loading screen runs to 100% and goes, THEN
  // the location title and the start sound - they used to begin under it.
  it("only the loading screen's own end clears it, and the title and sound come from there", () => {
    const fin = app.slice(app.indexOf("function warmFinished"), app.indexOf("let error = $state"));
    expect(fin).toContain("battleWarming = false");
    expect(fin).toContain("locIntro = locationIntroFor(");
    expect(fin).toContain('if (!locIntro) playAudio("battle.start");');
    expect(app).toContain("done={warmDone}");
    expect(app).toContain("onFinished={warmFinished}");
  });

  it("says which unit stalled when the ceiling passes", () => {
    expect(warm).toContain("warmOverdue = true");
    expect(warm).toContain("console.warn");
    expect(warm).toContain("warmPending");
  });

  it("offers a way out of a wait that has none of its own", () => {
    // Phaser's loader.timeout defaults to 0 and this game never sets one, so a
    // request that neither finishes nor errors fires nothing: without this the
    // screen is up for ever. Checked, because "there is no other bound" is the
    // premise the whole hatch rests on.
    const scene = readFileSync(resolve(process.cwd(), "src", "lib", "combat", "BattleSpriteScene.svelte"), "utf8");
    expect(scene).not.toMatch(/loader\s*:\s*\{/);
    expect(scene).not.toContain("loaderTimeout");

    expect(app).toContain("const WARM_STUCK_MS =");
    expect(app).toContain("warmStuck = true");
    expect(app).toContain("function continueAnyway()");
    expect(app).toContain('label: "Continue anyway"');
  });

  it("the hard limit offers the button and reveals NOTHING by itself", () => {
    const stuckFrom = app.indexOf("stuckTimer = setTimeout(");
    const stuckTo = app.indexOf("}, WARM_STUCK_MS)", stuckFrom);
    expect(stuckFrom, "the hard limit's setTimeout").toBeGreaterThan(-1);
    const body = app.slice(stuckFrom, stuckTo);
    // the same rule as the ceiling above: a timer may change what is SAID,
    // never what is covered
    expect(body).not.toContain("battleWarming");
    expect(body).not.toContain("endWarm");
    // and the button is the only thing that does end it
    expect(app).toMatch(/function continueAnyway\(\)[\s\S]*endWarm\(\);/);
  });

  it("the button is offered only after the limit, and says what was missing", () => {
    expect(app).toContain("action={warmStuck ? { label: \"Continue anyway\", onclick: continueAnyway } : null}");
    const cont = app.slice(app.indexOf("function continueAnyway()"), app.indexOf("const warmMessage"));
    expect(cont).toContain("console.warn");
    expect(cont).toContain("warmPending");
  });

  it("and shows that as the loading message, not as the scene", () => {
    expect(app).toContain("const warmMessage = $derived(");
    expect(app).toContain("message={warmMessage}");
    expect(app).toContain("onPendingUnits={(p) => (warmPending = p)}");
  });
});

describe("the loading screen's own way out", () => {
  // Rendered, not read: "the button is there and clicking it does the thing"
  // is behaviour, and the screen is small enough to mount for real.
  it("shows no button at all when the caller offers none", () => {
    render(Loading, { props: { message: "Entering battle…" } });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows the caller's button and fires it on click — once", async () => {
    let clicks = 0;
    render(Loading, {
      props: { message: "Still loading 6 of the fighters…", action: { label: "Continue anyway", onclick: () => { clicks++; } } },
    });
    const btn = screen.getByRole("button", { name: "Continue anyway" });
    expect(clicks).toBe(0); // nothing happens on its own
    await fireEvent.click(btn);
    expect(clicks).toBe(1);
  });

  it("keeps saying what it was told to say", () => {
    render(Loading, { props: { message: "Still loading 6 of the fighters…", action: { label: "Continue anyway", onclick: () => {} } } });
    expect(screen.getByText("Still loading 6 of the fighters…")).toBeTruthy();
  });
});
