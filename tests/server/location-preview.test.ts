/**
 * GET /api/dungeons shows every location's REAL fight: what Adventure's
 * region-menu row and its team select draw is the first wave and the boss the
 * battle started there fields (GameService.fightAt), never the dungeon's
 * config wave 1 (2026-10-18).
 *
 * Until then every Nelychbo row showed the config's first wave padded with
 * filler monsters - 1-1 grave diggers and witches while its published scene
 * fields skeletons and zombies, 1-4 a skeleton and a gargoyle against four
 * banshees - and the team select's boss square was a hard-coded lich on row
 * 8 of every region.
 *
 * The preview is held to `startManualBattle` at every location of every
 * region, not to the config both read. And a scene published here with a
 * line-up no config and no release scene has - three liches at Nelychbo 3 -
 * must come back in the preview: only the scene could have put it there.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { ISLANDS, LAST_STAGE, stageDungeonCandidates } from "../../src/game/regionStages";

// Importing the server module calls serve() at the top level.
vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));
vi.setConfig({ hookTimeout: 60_000, testTimeout: 60_000 });

type Enemy = { heroId: string; name: string; level: number };
type Fight = { enemies: Enemy[]; laterWaveHeroIds: string[]; boss: Enemy | null };
type DungeonView = Fight & { id: string; rows?: Record<string, Fight> };

let dataDir: string;
/** The switch as shipped, put back after each test that opens it. */
let SHIPPED_SOON: readonly string[] = [];
let world: typeof import("../../src/server/world");
let app: (typeof import("../../src/server/index"))["app"];

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "hc-loc-preview-"));
  process.env.DATA_DIR = dataDir;
  delete process.env.DEV_TOOLS;
  vi.resetModules();
  ({ app } = await import("../../src/server/index"));
  world = await import("../../src/server/world");
  const a = createAccount("preview-player", Date.now(), DEFAULT_CONFIG, referenceTeam(20, { unlockedSpells: 3 }));
  a.stageClears = Object.fromEntries(Object.keys(ISLANDS).map((k) => [k, { normal: LAST_STAGE, hard: 0 }]));
  a.energy = 100_000;
  // every region open (stageGate.ts regionOpen): the chapter done, the level for every unlock rule
  a.completedChapters = DEFAULT_CONFIG.progression.chapters.map((c) => c.id);
  a.playerLevel = 99;
  a.tutorialDone = true;
  world.accountsRepo.save(a);
  SHIPPED_SOON = [...world.config.progression.comingSoonRegions];
  // Fenrirs is closed to everyone (config.progression.comingSoonRegions,
  // 2026-11-12); its rows are still checked here as they will play once the
  // switch is off - the server reads the config on every request.
  (world.config.progression as { comingSoonRegions: readonly string[] }).comingSoonRegions = [];
});
afterAll(() => {
  (world.config.progression as { comingSoonRegions: readonly string[] }).comingSoonRegions = SHIPPED_SOON;
  delete process.env.DATA_DIR;
  rmSync(dataDir, { recursive: true, force: true });
});

async function dungeons(): Promise<DungeonView[]> {
  const res = await app.request("/api/dungeons", { headers: { "x-session": world.sessions.create("preview-player") } });
  expect(res.status).toBe(200);
  return (await res.json()) as DungeonView[];
}
/** What a row shows: the row's own fight where the server sends one, else the dungeon's - Adventure's forRow. */
const preview = (list: DungeonView[], dungeonId: string, location: number): Fight => {
  const d = list.find((x) => x.id === dungeonId)!;
  return d.rows?.[location] ?? d;
};
let n = 0;
/** The battle a start at this location really fields: wave 1 by name in order, and who is the boss.
 *  (A battle unit carries no level - its stats are the level's times the dungeon's scaling.) */
function started(dungeonId: string, location: number) {
  const account = world.accountsRepo.get("preview-player")!;
  const s = world.game.startManualBattle({
    accountId: account.id, battleId: `preview-${++n}`, dungeonId, teamHeroInstanceIds: account.activeTeam, location,
  });
  const waves = [s.battleInput.enemies, ...(s.battleInput.enemyWaves ?? [])];
  return {
    first: waves[0]!.map((u) => u.name),
    boss: waves.flat().filter((u) => u.boss).map((u) => u.name),
  };
}

describe("GET /api/dungeons: each location's real fight", () => {
  it("is a server without dev tools, holding the release's scenes", () => {
    expect(world.DEV_TOOLS).toBe(false);
    expect(Object.keys(world.officialScenes.all()).length).toBeGreaterThan(0);
  });

  it("every row of every region previews the first wave the battle there fields", async () => {
    const list = await dungeons();
    let checked = 0;
    for (const island of Object.keys(ISLANDS)) {
      for (let location = 1; location <= LAST_STAGE; location++) {
        const dungeonId = stageDungeonCandidates(island, location)[0];
        if (!dungeonId) continue;
        const shown = preview(list, dungeonId, location).enemies.map((e) => e.name);
        expect(shown, `${island} ${location} (${dungeonId})`).toEqual(started(dungeonId, location).first);
        checked++;
      }
    }
    expect(checked, "Nelychbo, Windhaven, Verdanthia, Hellvorge: eight rows each").toBe(32);
  });

  it("Nelychbo's rows show their scenes, not the config's waves", async () => {
    const list = await dungeons();
    // values only the release's scenes have: skeletons at 1-1, four banshees at 1-4
    expect(preview(list, "nelychbo-1", 1).enemies.map((e) => e.heroId)).toEqual(["skeleton", "skeleton", "zombie", "zombie"]);
    expect(preview(list, "nelychbo-2", 4).enemies.map((e) => e.heroId)).toEqual(["banshee", "banshee", "banshee", "banshee"]);
    expect(DEFAULT_CONFIG.dungeons["nelychbo-2"]!.enemies.map((e) => e.heroId)).not.toContain("banshee");
  });

  it("only a chapter's boss fight has a boss, and it is the one the battle marks", async () => {
    const list = await dungeons();
    for (const island of Object.keys(ISLANDS)) {
      for (let location = 1; location <= LAST_STAGE; location++) {
        const dungeonId = stageDungeonCandidates(island, location)[0];
        if (!dungeonId) continue;
        const boss = preview(list, dungeonId, location).boss;
        const marked = started(dungeonId, location).boss;
        if (island === "nightfallen" && location === LAST_STAGE) {
          expect(boss?.name, "Lord's Grave").toBe("Lich");
          expect(marked).toEqual(["Lich"]);
        } else {
          // Windhaven's and Hellvorge's gargoyle, Verdanthia's lich: marked in
          // battle, but no chapter's finale - no boss window
          expect(boss, `${island} ${location}`).toBeNull();
        }
      }
    }
  });

  it("a scene published now is what the row previews at once", async () => {
    const before = preview(await dungeons(), "nelychbo-2", 3).enemies.map((e) => e.heroId);
    expect(before).not.toEqual(["lich", "lich", "lich"]);
    const scene = world.officialScenes.get("nelychbo-3-1") as Record<string, unknown>;
    world.officialScenes.set("nelychbo-3-1", { ...scene, enemies: [0, 1, 2].map((slot) => ({ id: "lich", slot, x: slot, y: 0, scaleMult: 1, rotDeg: 0 })) });
    try {
      const shown = preview(await dungeons(), "nelychbo-2", 3).enemies.map((e) => e.heroId);
      expect(shown).toEqual(["lich", "lich", "lich"]);
      expect(started("nelychbo-2", 3).first).toEqual(["Lich", "Lich", "Lich"]);
    } finally {
      world.officialScenes.set("nelychbo-3-1", scene);
    }
  });
});
