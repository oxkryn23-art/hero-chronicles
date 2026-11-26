/**
 * The boss stage's boss (2026-11-11, the designer: "the Iron Golem boss instead of the Lich
 * King"). Nelychbo's row 8, Lord's Grave, ends on nelychbo-8-3: the lich in the scene's slot 0,
 * two bone golems beside him. The server's last wave must field the lich as its boss - the one
 * unit its view marks `boss` - and the bone golems as plain monsters; the client stands the
 * marked unit as the boss (web/src/lib/combat/enemyFormation.test.ts holds the client's half).
 *
 * The real fight: ManualBattles on the GameService with the release's own scenes
 * (content/officialScenes.json), every wave before the last cleared by the dev instakill.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { ManualBattles, type ManualState } from "../../src/server/manual";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { fightBoss } from "../../src/game/regionStages";
import { readReleaseScenes } from "../../src/server/releaseScenes";
import { RELEASE_SCENES } from "../game/scenes.fixture";

const NOW = 1_000_000;

function lastWaveOfRow8(): Extract<ManualState, { status: "awaiting" }> {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount("demo", NOW, DEFAULT_CONFIG, referenceTeam());
  a.energy = 999;
  a.stageClears = { nightfallen: { normal: 7, hard: 0 } }; // row 8 open
  accounts.save(a);
  const game = new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: DEFAULT_CONFIG, officialScenes: RELEASE_SCENES });
  const manual = new ManualBattles(game);
  const { battleId, state: first } = manual.start("demo", "nelychbo-boss", accounts.get("demo")!.activeTeam, 8);
  let state = first;
  for (let i = 0; i < 5 && state.status === "awaiting" && !state.lastWave; i++) state = manual.instakill(battleId, "demo");
  if (state.status !== "awaiting" || !state.lastWave) throw new Error(`never reached the last wave (${state.status})`);
  return state;
}

describe("the boss stage: Lord's Grave's last wave (nelychbo-8-3)", () => {
  it("the published scene puts the lich in slot 0 and bone golems beside him", () => {
    const scene = readReleaseScenes()["nelychbo-8-3"] as { enemies: { id: string; slot: number }[] };
    expect(scene.enemies.map((f) => [f.slot, f.id])).toEqual([[0, "lich"], [1, "bonegolem"], [2, "bonegolem"]]);
  });

  it("the chapter's boss is the lich, in the config and on the fight's own view", () => {
    const fight = DEFAULT_CONFIG.dungeons["nelychbo-boss"]!;
    expect(fightBoss(fight, DEFAULT_CONFIG.progression.chapters)?.heroId).toBe("lich");
  });

  it("the last wave marks the lich, and only him, as the boss - in the scene's slot order", () => {
    const state = lastWaveOfRow8();
    const wave = state.enemies.filter((u) => u.alive);
    // the server's order is the scene's slot order (scene-dungeon.ts): the lich first
    expect(wave.map((u) => u.name)).toEqual(["Lich", "Bone Golem", "Bone Golem"]);
    expect(wave.filter((u) => u.boss).map((u) => u.name)).toEqual(["Lich"]);
    for (const u of wave) if (u.name !== "Lich") expect(u.boss).toBeUndefined();
    // the bone golems are not the boss even where they have the HP (the old client rule): the mark decides
    expect(state.allies.every((u) => u.boss === undefined)).toBe(true);
  });
});
