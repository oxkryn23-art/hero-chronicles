/**
 * The knight's word after the first lost PvE fight - once per account, never
 * during the tutorial (which handles its own lost battle). The server decides
 * WHEN it is due (`settleRun` sets `Account.lossTip`, the account view says
 * `lossTipDue`) and remembers that it was shown (`POST
 * /api/account/loss-tip-seen`); the client only decides where to show it.
 *
 * It comes with Basic Scrolls (`config.firstLossScrolls`, the developer
 * 2026-10-19: "beginnings are always hard", and 3x Basic Scroll), which the
 * server hands over in the same step that marks the word seen.
 *
 * The COPY is placeholder text written from the developer's brief, not his
 * script.
 */
import type { TutorialLine } from "../../../../src/game/types";
import { DEFAULT_CONFIG } from "../../../../src/game/config";

const KNIGHT = { speaker: "Knight", portrait: "/ui/portraits/knight.webp?v=2" } as const;

export const LOSS_TIP_LINES: readonly TutorialLine[] = [
  { ...KNIGHT, text: "Beginnings are always hard, {name}. Every Hero has been driven back at least once." },
  { ...KNIGHT, text: "Take these {scrolls} Basic Scrolls and summon new allies to stand with you." },
  { ...KNIGHT, text: "Make your team stronger, then go back and show those monsters what you have learned." },
];

/** The lines, with the player's own name and the scrolls the server hands over in them. */
export function lossTipLines(playerName: string, scrolls: number = DEFAULT_CONFIG.firstLossScrolls): TutorialLine[] {
  return LOSS_TIP_LINES.map((l) => ({ ...l, text: l.text.replaceAll("{name}", playerName).replaceAll("{scrolls}", String(scrolls)) }));
}

/**
 * Whether to show it now: the server says it is due, no tutorial step is up,
 * and the player is back from the fight (App's "home" phase - the village or
 * a screen over it, never the fight or its loading cover). `dismissed` is
 * the client's own "already shown this session", so the word does not come
 * back while the acknowledgement is still on its way.
 */
export function showLossTip(s: {
  lossTipDue: boolean | undefined;
  tutorialActive: boolean;
  phase: string;
  dismissed: boolean;
}): boolean {
  return s.lossTipDue === true && !s.tutorialActive && s.phase === "home" && !s.dismissed;
}
