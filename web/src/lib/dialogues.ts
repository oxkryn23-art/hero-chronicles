/**
 * The shape of one line shown by `Dialogue.svelte`. `sprite` (a hero/monster
 * name) draws a portrait.
 *
 * The scripts themselves live in the tutorial config (`config.tutorial.steps`,
 * src/game/config.ts), which the server hands to the client with the step. The
 * intro that used to sit here moved there, so that whether a player has seen
 * it is a fact about the ACCOUNT, not about one browser's localStorage.
 */

import type { TutorialLine } from "../../../src/game/types";

export type DialogueLine = TutorialLine;
