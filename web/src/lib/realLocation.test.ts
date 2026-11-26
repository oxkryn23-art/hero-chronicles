/**
 * Try Spells and Sprite Lab field what the SERVER fields (2026-10-09, the
 * developer: "they must copy the real location exactly - waves, line-ups,
 * levels, the fallen of earlier waves, the lich's raising as the engine has
 * it"). Each location's every wave is compared against the battle
 * GameService.startManualBattle builds there - the same call a real start
 * makes, with published scenes on (a dev server) - not against the config
 * entries both sides read, which would pass just as well if both read them
 * wrong.
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../../src/game/notify";
import { GameService } from "../../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../../src/game/repository";
import { fixedClock } from "../../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../../src/game/config";
import { ISLANDS } from "../../../src/game/regionStages";
import { initState, markFallen, spawnNextWave } from "../../../src/engine/state";
import { Rng } from "../../../src/engine/rng";
import { runTurn } from "../../../src/engine/turn";
import { createSandbox, locationsOf, regionList, cast, unitOf } from "./trySpells";
import { realWaveAt } from "./realLocation";

const NOW = 1_000_000;
// A published scene over Lord's Grave's boss wave and one over East's first,
// so the comparison covers a scene-built wave as well as the config's own.
const SCENES: Record<string, unknown> = {
  "nelychbo-8-3": { enemies: [{ id: "lich", slot: 0 }, { id: "skeleton", slot: 1 }, { id: "zombie", slot: 2 }] },
  "nelychbo-3-1": { enemies: [{ id: "banshee", slot: 0 }, { id: "bonegolem", slot: 1 }] },
};
const reader = { get: (k: string) => SCENES[k] };
// Fenrirs is closed to players (config.progression.comingSoonRegions), but
// Try Spells and Sprite Lab still build its locations: they are compared with
// the battle the server WILL field there once the switch is off.
const OPEN_CONFIG = { ...DEFAULT_CONFIG, progression: { ...DEFAULT_CONFIG.progression, comingSoonRegions: [] } };

function serverStart(dungeonId: string, location: number, scenes = reader) {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount("p1", NOW, undefined, referenceTeam());
  a.playerLevel = 40;
  // Every row open (src/game/stageGate.ts): rows open by clearing, not by level.
  a.completedChapters = [DEFAULT_CONFIG.progression.chapters[0]!.id];
  a.stageClears = Object.fromEntries(Object.keys(ISLANDS).map((k) => [k, { normal: 8, hard: 0 }]));
  a.energy = 10_000;
  accounts.save(a);
  const service = new GameService({ notify: new NotificationStore(50),
    accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config: OPEN_CONFIG,
    officialScenes: scenes,
  });
  const started = service.startManualBattle({ accountId: "p1", dungeonId, teamHeroInstanceIds: ["h-dagerna", "h-lena", "h-flena"], battleId: `b-${dungeonId}-${location}`, location });
  return started.battleInput;
}
function serverWaves(dungeonId: string, location: number) {
  const input = serverStart(dungeonId, location);
  return [input.enemies, ...(input.enemyWaves ?? [])];
}

const view = (h: { name: string; stats: object; skills: { id: string }[]; boss?: boolean }) =>
  JSON.stringify({ name: h.name, stats: h.stats, boss: !!h.boss, skills: h.skills.map((s) => s.id) });

const places = regionList().flatMap((r) => locationsOf(r.island).map((l) => ({ island: r.island, ...l })));

describe("every location, every wave: what the server fields", () => {
  it("covers Nelychbo's eight rows at least", () => {
    expect(places.filter((p) => p.island === "nightfallen").length).toBe(8);
  });

  for (const p of places) {
    it(`${p.island} ${p.location} (${p.dungeonId})`, () => {
      const real = serverWaves(p.dungeonId, p.location);
      for (let w = 0; w < real.length; w++) {
        const sb = createSandbox({ island: p.island, location: p.location, wave: w, team: ["mesna", "lena", "flena", "feekin"], level: 20, seed: "s" }, reader);
        const enemies = sb.state.units.filter((u) => u.side === "enemy");
        // this wave's line-up: names, stats, boss flag - and the spells its level unlocks
        const own = enemies.filter((u) => !sb.fallenIds.has(u.id));
        expect(own.map((u) => JSON.stringify({ name: u.name, stats: u.base, boss: !!u.boss, skills: u.skills.map((s) => s.id) })),
          `wave ${w + 1}`).toEqual(real[w]!.map(view));
        // the fallen: every earlier wave's monsters, in the battle's order, with the battle's ids
        expect(enemies.filter((u) => sb.fallenIds.has(u.id)).map((u) => `${u.id}:${u.name}`), `fallen at wave ${w + 1}`)
          .toEqual(real.slice(0, w).flat().map((h, i) => `enemy-${i}:${h.name}`));
        // Sprite Lab's readout: the same wave count, names and levels
        const rw = realWaveAt("nelychbo", p.location, w + 1, reader);
        if (p.island === "nightfallen") {
          expect(rw.waveCount).toBe(real.length);
          expect(rw.enemies.map((e) => e.name)).toEqual(real[w]!.map((h) => h.name));
        }
      }
    });
  }
});

describe("the lich's raising in Try Spells is the engine's", () => {
  for (const [label, scenes] of [["the config's lich alone", { get: () => undefined }], ["a published scene beside him", reader]] as const) {
    it(`raises what a real battle raises when he first acts - ${label}`, () => {
      // the real battle: the server's own start, every earlier wave cut down, his wave reached
      const input = serverStart("nelychbo-boss", 8, scenes);
      const st = initState(input.allies, input.enemies, new Rng("s"), 1000, input.enemyWaves ?? []);
      for (let w = 0; w < 2; w++) {
        for (const u of st.units) if (u.side === "enemy" && u.alive) { u.hp = 0; markFallen(st, u); }
        spawnNextWave(st);
      }
      const lich = st.units.find((u) => u.name === "Lich" && u.alive)!;
      const raise = lich.skills.find((s) => (s.revivePct ?? 0) > 0)!;
      expect(raise, "the lich at his level has his raising").toBeDefined();
      // and the bench, at the same wave
      const sb = createSandbox({ island: "nightfallen", location: 8, wave: 2, team: ["mesna", "lena", "flena", "feekin"], level: 20, seed: "s" }, scenes);
      // the first of his own wave beside him falls in both (the scene's wave has two; the config's lich stands alone)
      const besideId = st.units.find((u) => u.side === "enemy" && u.alive && u !== lich)?.id;
      for (const s of [st, sb.state]) {
        const u = s.units.find((x) => x.id === besideId);
        if (u) { u.hp = 0; markFallen(s, u); }
      }
      const n = st.log.length;
      runTurn(st, lich, () => ({ skillId: raise.id, targetId: lich.id }));
      const real = st.log.slice(n).filter((e) => e.type === "unit-revived");
      const m = sb.state.log.length;
      expect(cast(sb, unitOf(sb, lich.id)!.id, raise.id, lich.id), "the bench casts only what the engine accepts").toBe(!!besideId);
      const bench = sb.state.log.slice(m).filter((e) => e.type === "unit-revived");
      expect(bench).toEqual(real);
      // only his own wave's fallen, never the five of the two earlier waves (ENGINE_VERSION 15)
      expect(real.map((e) => (e as { unitId: string }).unitId)).toEqual(besideId ? [besideId] : []);
    });
  }
});
