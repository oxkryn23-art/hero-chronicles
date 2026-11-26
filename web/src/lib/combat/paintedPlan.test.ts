/**
 * The battle's load plan for painted files (paintedPlan.ts) holds every file any skill of any fighter can
 * draw: each is played through the battle scene's own effect hooks (paintedAsks.ts), and what it asked for
 * must be in its row. With UPDATE_PAINTED_NEEDS=1 the table is written from what was asked instead.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_CONFIG } from "../../../../src/game/config";
import { asksOfChar, asksOfSkill, landsOf, type SkillLike } from "./paintedAsks";
import { PAINTED_ALWAYS, paintedNeedsOf, _NEEDS } from "./paintedPlan";
import { PAINTED, paintedArt, paintedFiles, type PaintedName } from "./paintedVfx";

// Phaser reads a 2d canvas as it loads; jsdom has none (BattleSpriteScene.test.ts says more)
if (typeof HTMLCanvasElement !== "undefined" && !(HTMLCanvasElement.prototype as unknown as { __phaserProbeStub?: boolean }).__phaserProbeStub) {
  const fakeCtx = { fillStyle: "", globalCompositeOperation: "source-over", fillRect() {}, drawImage() {}, putImageData() {}, getImageData() { return { data: new Uint8ClampedArray([10, 20, 30, 127]) }; } };
  const orig = HTMLCanvasElement.prototype.getContext;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (HTMLCanvasElement.prototype as any).getContext = function (type: string, opts?: unknown) { return type === "2d" ? fakeCtx : orig.call(this, type as never, opts as never); };
  (HTMLCanvasElement.prototype as unknown as { __phaserProbeStub: boolean }).__phaserProbeStub = true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let Scene: any;
beforeAll(async () => {
  const Phaser = (await import("phaser")).default;
  (globalThis as unknown as { Phaser: unknown }).Phaser = Phaser;
  Scene = (await import("./BattleSpriteScene.js")).BattleSpriteScene;
}, 30_000);

const HEROES = DEFAULT_CONFIG.heroes as unknown as Record<string, { skills: SkillLike[] }>;

describe("the painted files a battle loads before it starts", () => {
  it("every skill of every fighter draws only files its row holds", () => {
    const errors: string[] = [];
    const asked: Record<string, PaintedName[]> = {};
    for (const [id, h] of Object.entries(HEROES)) asked[id] = [...asksOfChar(Scene, id, h.skills, errors)].sort();
    // the hooks ran to their end: an effect that threw part-way would have asked for less than it draws
    expect(errors).toEqual([]);
    if (process.env.UPDATE_PAINTED_NEEDS) {
      // run from web/, as every web test is
      writeFileSync(resolve("src/lib/combat/paintedNeeds.json"), JSON.stringify(asked, null, 1) + "\n");
      return;
    }
    const missing: string[] = [];
    for (const [id, names] of Object.entries(asked)) {
      const plan = paintedNeedsOf([id]);
      for (const n of names) if (!plan.has(n)) missing.push(`${id}: ${n}`);
    }
    expect(missing, "UPDATE_PAINTED_NEEDS=1 writes the table again (paintedPlan.ts)").toEqual([]);
  }, 300_000);

  it("the harness sees a file being asked for: Hanca's cannonball, Lena's holy heal, the lich's raising", () => {
    const skill = (char: string, pick: (s: SkillLike) => boolean) => HEROES[char]!.skills.find(pick)!;
    expect(asksOfSkill(Scene, "hanca", skill("hanca", (s) => /cannon/.test(s.id)), "ally")).toContain("cannonball");
    expect(asksOfSkill(Scene, "lena", skill("lena", (s) => landsOf(s).heal), "ally")).toContain("heal_ring");
    expect(asksOfSkill(Scene, "lich", skill("lich", (s) => landsOf(s).revive), "enemy")).toContain("lch_column");
  });

  it("has a row for every fighter in the config, and names only files that exist", () => {
    expect(Object.keys(_NEEDS).sort()).toEqual(Object.keys(HEROES).sort());
    const files = new Set(paintedFiles().map((f) => f.name));
    for (const names of Object.values(_NEEDS)) for (const n of names) {
      expect(n in PAINTED, n).toBe(true);
      expect(files.has(n), n).toBe(true);
    }
    for (const n of PAINTED_ALWAYS) expect(files.has(n), n).toBe(true);
  });

  it("an effect asking for a file that is there and not loaded tells the scene; one the folder lacks does not", () => {
    const wanted: string[] = [];
    const scene = { textures: { exists: () => false }, _wantPainted: (n: string) => wanted.push(n) };
    expect(paintedArt(scene, "tornado")).toBeNull();
    expect(paintedArt(scene, "trail_fire" as PaintedName)).toBeNull();
    const lacking = (Object.keys(PAINTED) as PaintedName[]).find((n) => !paintedFiles().some((f) => f.name === n))!;
    paintedArt(scene, lacking);
    expect(wanted).toEqual(["tornado", ...(paintedFiles().some((f) => f.name === "trail_fire") ? ["trail_fire"] : [])]);
  });

  it("a fighter the table does not know loads every file", () => {
    expect(paintedNeedsOf(["no-such-fighter"]).size).toBe(paintedFiles().length);
  });

  it("a battle loads far less than every file", () => {
    // the tutorial's first fight: two heroes against gargoyles and skeletons
    const plan = paintedNeedsOf(["flena", "memfis", "gargoyle", "skeleton"]);
    expect(plan.size).toBeLessThan(paintedFiles().length / 3);
    expect([...plan]).toEqual(expect.arrayContaining(["stun_star", "mon_smoke", "imp_lightning"]));
  });
});
