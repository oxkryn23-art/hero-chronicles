/**
 * Every cue the engine can play: cues.ts's, spellCues.ts's, voiceCues.ts's and
 * teamCues.ts's.
 *
 * TEMPORARY, until spellCues.ts's SPELL_SFX rows are moved into cues.ts (see
 * that file's header for why they are not there yet). Then this file goes and
 * engine.ts imports CUES from cues.ts again.
 */
import { CUES, type Cue, type CueId } from "./cues";
import { SPELL_SFX, type SpellSfxId } from "./spellCues";
import { VOICE_SFX_ROWS, type VoiceSfxId } from "./voiceCues";
import { TEAM_SFX, type TeamSfxId } from "./teamCues";

export type AnyCueId = CueId | SpellSfxId | VoiceSfxId | TeamSfxId;
export const TABLE: Record<AnyCueId, Cue> = { ...CUES, ...SPELL_SFX, ...VOICE_SFX_ROWS, ...TEAM_SFX };
