/**
 * A server WITHOUT DEV_TOOLS - the public one - fields the published scenes'
 * waves at every Nelychbo location (2026-10-18).
 *
 * Until then the battle read scenes for its roster only with DEV_TOOLS
 * (world.ts `SCENE_AWARE`), and a live server got its scenes only from
 * a separate scene import: the public game fielded the config's waves on the
 * scenes' maps and slots, rows 3-7 all played one fight, and the lich stood
 * alone in his wave and never raised anyone. Now the scenes travel in the
 * release (content/officialScenes.json) and every server reads them.
 *
 * This boots the real world module on EMPTY data with DEV_TOOLS unset and
 * starts each location through the world's own GameService. What a wave must
 * be is read from the release file here, not from the server's resolver
 * (scene-dungeon.ts): the published figures in slot order, by name. The
 * values only the scene could have produced - grave diggers and zombies at
 * Nelychbo 3, two bone golems beside the lich at 8 - are not in the config's
 * waves at all.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { dungeonIdForStage } from "../../src/game/regionStages";
import { RELEASE_SCENES_FILE } from "../../src/server/releaseScenes";
import { resolveBattle } from "../../src/engine/index";
import { autoPolicy } from "../../src/engine/policy";
import type { DecisionMaker } from "../../src/types/io";

// Importing the server module calls serve() at the top level.
vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));

type Scene = { enemies?: { id: string; slot: number }[] };
const RELEASE: Record<string, Scene> = JSON.parse(readFileSync(RELEASE_SCENES_FILE, "utf8"));
const nameOf = (id: string) => DEFAULT_CONFIG.heroes[id]!.name;
/** The release's wave at `<location>-<part>`, by name in slot order; null where it publishes none. */
const sceneWave = (location: number, part: number): string[] | null => {
  const figs = RELEASE[`nelychbo-${location}-${part}`]?.enemies;
  return figs?.length ? [...figs].sort((a, b) => a.slot - b.slot).map((f) => nameOf(f.id)) : null;
};

let dataDir: string;
let world: typeof import("../../src/server/world");
let app: (typeof import("../../src/server/index"))["app"];

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "hc-prod-scenes-"));
  process.env.DATA_DIR = dataDir;
  delete process.env.DEV_TOOLS;
  ({ app } = await import("../../src/server/index"));
  world = await import("../../src/server/world");
  const a = createAccount("prod-player", Date.now(), DEFAULT_CONFIG, referenceTeam(20, { unlockedSpells: 3 }));
  a.stageClears = { nightfallen: { normal: 8, hard: 0 } };
  a.energy = 10_000;
  world.accountsRepo.save(a);
}, 60_000);
afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

function wavesAt(location: number): string[][] {
  const account = world.accountsRepo.get("prod-player")!;
  const started = world.game.startManualBattle({
    accountId: account.id, battleId: `prod-${location}`, dungeonId: dungeonIdForStage("nightfallen", location)!,
    teamHeroInstanceIds: account.activeTeam, location,
  });
  return [started.battleInput.enemies, ...(started.battleInput.enemyWaves ?? [])].map((w) => w.map((u) => u.name));
}

describe("the public server (no DEV_TOOLS) and the release's scenes", () => {
  it("is a server without dev tools, holding the release's scenes on data that had none", () => {
    expect(world.DEV_TOOLS).toBe(false);
    expect(Object.keys(world.officialScenes.all()).sort()).toEqual(Object.keys(RELEASE).sort());
  });

  it("every Nelychbo location fields the published waves", () => {
    for (let location = 1; location <= 8; location++) {
      const waves = wavesAt(location);
      for (let part = 1; part <= 3; part++) {
        const want = sceneWave(location, part);
        if (want) expect(waves[part - 1], `Nelychbo ${location}, wave ${part}`).toEqual(want);
      }
    }
  });

  it("Nelychbo 8's last wave is the lich with his two bone golems, not the lich alone", () => {
    const waves = wavesAt(8);
    expect(waves).toHaveLength(3);
    expect(waves[2]).toEqual([nameOf("lich"), nameOf("bonegolem"), nameOf("bonegolem")]);
  });

  it("Nelychbo 8: the lich raises a fallen bone golem of his own wave, never a monster of waves 1-2", () => {
    const account = world.accountsRepo.get("prod-player")!;
    const started = world.game.startManualBattle({
      accountId: account.id, battleId: "prod-raise", dungeonId: "nelychbo-boss", teamHeroInstanceIds: account.activeTeam, location: 8,
    });
    // the production fight's enemies as built; heroes made tough enough to reach wave 3 with the eight
    // monsters of waves 1-2 lying dead (Lord's Grave beats an ungeared level-20 team as it is)
    const input = { ...started.battleInput, allies: started.battleInput.allies.map((a) => ({ ...a, stats: { ...a.stats, hp: a.stats.hp * 400, atk: a.stats.atk * 3 } })) };
    // the heroes strike the golems and spare the lich, so a golem falls while he stands
    const decide: DecisionMaker = (ctx) => {
      if (ctx.actor.side !== "ally") return autoPolicy(ctx);
      const target = ctx.enemies.find((e) => e.name === nameOf("bonegolem")) ?? ctx.enemies.find((e) => e.name !== nameOf("lich")) ?? ctx.enemies[0]!;
      const skill = ctx.availableSkills.find((k) => k.targetType === "enemy-single") ?? ctx.availableSkills[0]!;
      return { skillId: skill.id, targetId: target.id };
    };
    const log = resolveBattle(input, decide).log;
    const waveOf = new Map<string, number>();
    let wave = 1;
    const raised: { name: string; fellIn: number; raisedIn: number }[] = [];
    const names = new Map<string, string>();
    for (const e of log) {
      if (e.type === "battle-start") for (const u of e.units) { names.set(u.id, u.name); if (u.side === "enemy") waveOf.set(u.id, 1); }
      if (e.type === "wave-start") { wave = e.wave; for (const u of e.units) { names.set(u.id, u.name); waveOf.set(u.id, e.wave); } }
      if (e.type === "unit-revived") raised.push({ name: names.get(e.unitId)!, fellIn: waveOf.get(e.unitId)!, raisedIn: wave });
    }
    expect([...waveOf.values()].filter((w) => w < 3).length, "waves 1-2 were fought").toBe(8);
    expect(raised.length, "the lich raised nobody").toBeGreaterThan(0);
    for (const r of raised) expect(r).toEqual({ name: nameOf("bonegolem"), fellIn: 3, raisedIn: 3 });
  });

  it("rows 3-7 are five fights, not the config's one fight five times", () => {
    const fights = new Set([3, 4, 5, 6, 7].map((l) => JSON.stringify(wavesAt(l))));
    expect(fights.size).toBe(5);
  });

  it("the battle route itself: Nelychbo 1's wave is the scene's", async () => {
    const token = world.sessions.create("prod-player");
    const res = await app.request("/api/battles", {
      method: "POST",
      headers: { "x-session": token, "content-type": "application/json" },
      body: JSON.stringify({ dungeonId: "nelychbo-1", location: 1 }),
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const { state } = (await res.json()) as { state: { enemies: { name: string }[] } };
    expect(state.enemies.map((e) => e.name)).toEqual(sceneWave(1, 1));
  });
});
