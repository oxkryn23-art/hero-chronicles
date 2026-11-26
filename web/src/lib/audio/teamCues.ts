// ===========================================================================
//  teamCues.ts - the sound of taking a hero back out of a team slot
//  (2026-10-11).
//
//  Its own file, beside spellCues.ts and voiceCues.ts and for the same
//  reason: cues.ts has the developer's unfinished edits in it. The row reaches
//  the engine through audio/table.ts; merging it into cues.ts later, next to
//  "team.slot", is the same mechanical move spellCues.ts's header describes.
//
//  The file is team.slot's own sfx_team_slot.ogg played backwards, five
//  semitones lower and softer (variant C of three, the developer's pick by
//  ear), so placing and removing sound like a pair and are never mistaken
//  for each other. Plays in App.svelte when a hero leaves a slot.
// ===========================================================================

import type { Cue } from "./cues";

export const TEAM_SFX = {
  "team.unslot": {
    bus: "sfx",
    tone: { type: "square", freq: [440], step: 0.04, peak: 0.09 },
    file: "sfx_team_unslot.ogg",
  },
} as const satisfies Record<string, Cue>;

export type TeamSfxId = keyof typeof TEAM_SFX;
