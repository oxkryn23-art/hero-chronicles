/**
 * teamCues.ts's one row against the game: it reaches the engine's table, its
 * file is shipped and is not team.slot's own file, and App plays it when a
 * hero is taken out of a slot.
 */
import { describe, expect, it } from "vitest";
import { HAS_AUDIO } from "../test/pipelineSources";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TABLE } from "./table";
import { TEAM_SFX } from "./teamCues";

const AUDIO = resolve(__dirname, "../../../public/audio");

describe("team.unslot", () => {
  it("is in the engine's table, from teamCues.ts", () => {
    expect(TABLE["team.unslot"]).toBe(TEAM_SFX["team.unslot"]);
  });

  it.skipIf(!HAS_AUDIO)("plays a shipped file that is not team.slot's", () => {
    const own = resolve(AUDIO, TABLE["team.unslot"].file!);
    const slot = resolve(AUDIO, TABLE["team.slot"].file!);
    expect(existsSync(own)).toBe(true);
    expect(readFileSync(own).equals(readFileSync(slot))).toBe(false);
  });

  it("is what App plays when a hero leaves a slot, and team.slot when one enters", () => {
    const app = readFileSync(resolve(__dirname, "../../App.svelte"), "utf8");
    expect(app).toContain('playAudio(inTeam ? "team.unslot" : "team.slot")');
  });
});
