/**
 * A heal sounds as its healer's own where it has one (2026-10-11, round 3, the developer's pick "dark heal B3"):
 * the death knight healing from the damage he drains is dark - spell.soul.heal - and everyone else's heal stays
 * spell.heal. Played through the real Battle, from the heal event's own source.
 */
import { render, waitFor } from "@testing-library/svelte";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BattleState } from "./api";
import { HEAL_SOUND, healSoundOf, SPELL_SFX } from "./audio/spellCues";

const played: string[] = [];
vi.mock("./audio", async (orig) => ({
  ...(await orig<typeof import("./audio")>()),
  play: (cue: string) => {
    played.push(cue);
    return { duration: 1, stop: () => {}, fadeOut: () => {} };
  },
}));
const { default: Battle } = await import("./Battle.svelte");

const unit = (id: string, name: string, side: "ally" | "enemy", hp = 100) =>
  ({ id, name, side, hp, maxHp: 100, atb: 0, alive: true, effects: [], element: null });
const start = (units: { id: string; name: string }[]) => ({ type: "battle-start", units });
const state = (allies: object[], enemies: object[], log: object[], actorId = "ally-0") =>
  ({ status: "awaiting", turn: 1, actorId, availableSkills: [], allies, enemies, wave: 1, lastWave: true, log }) as unknown as BattleState;
const settled = (c: HTMLElement) => waitFor(() => expect(c.querySelector(".battle.seqlock")).toBeNull(), { timeout: 20000 });

beforeEach(() => { played.length = 0; });

/** The heal sounds played when `healer` (an enemy) heals itself, as a standalone moment of the log. */
async function healBy(healer: string): Promise<string[]> {
  const opening = [start([{ id: "ally-0", name: "Mesna" }, { id: "enemy-0", name: healer }]), { type: "turn-start", unitId: "ally-0" }];
  const { container, rerender } = render(Battle, {
    props: { battle: state([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", healer, "enemy", 50)], opening), onSubmit: () => {}, onExit: () => {} },
  });
  await settled(container);
  played.length = 0;
  await rerender({
    battle: state([unit("ally-0", "Mesna", "ally")], [unit("enemy-0", healer, "enemy", 80)], [
      ...opening,
      { type: "turn-start", unitId: "enemy-0" },
      { type: "heal", turn: 1, sourceId: "enemy-0", targetId: "enemy-0", amount: 30 },
      { type: "turn-start", unitId: "ally-0" },
    ]),
  });
  await settled(container);
  return played.filter((c) => c === HEAL_SOUND || c === "spell.soul.heal");
}

describe("a heal's sound is its healer's", () => {
  it("the death knight's heal is the dark one, B3 as approved; another healer's the heal", async () => {
    expect(await healBy("Deathknight")).toEqual(["spell.soul.heal"]);
    expect(await healBy("Lich")).toEqual([HEAL_SOUND]);
  }, 60000);

  it("the dark heal is the approved build: Life Tap drawn in backwards, a low bloom at its end", () => {
    expect(healSoundOf("deathknight")).toBe("spell.soul.heal");
    expect(healSoundOf("lena")).toBe(HEAL_SOUND);
    expect(healSoundOf(null)).toBe(HEAL_SOUND);
    const file = SPELL_SFX["spell.soul.heal"].file;
    const entry = (JSON.parse(readFileSync(resolve(process.cwd(), "..", "tools", "audio", "battle_sfx.json"), "utf8")) as { files: { file: string; layers: { src: string; reverse?: boolean }[] }[] })
      .files.find((f) => f.file === file)!;
    expect(entry.layers[0]!.src).toBe("heroes/universal_hit/Dark_Spell_Life_Tap_03.wav");
    expect(entry.layers[0]!.reverse).toBe(true);
  });
});
