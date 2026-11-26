/**
 * The village's buttons and buildings as tutorial targets: a step that says
 * "open the Shop" ends when the Shop IS open, not on a press the coach saw.
 *
 * Why: the coach counts a press anywhere inside the target's rect grown by its
 * 8 px margin (the same margin the hole in the dim has, `PAD` in
 * TutorialCoach). A press in that margin is inside the hole but outside the
 * button, so it reaches whatever is beside it and opens nothing - and still
 * counted. Pressing 5 px to the right of "Heroes" completed `open-heroes` on
 * the server while the player stayed in the village, and `pick-hero`, whose
 * only target is inside the Heroes screen, had nothing to point at (found
 * 2026-10-04, every time). The Summon Platform is a Phaser zone on a camera
 * that pans, the world map's plaque problem over again.
 *
 * Every one of these opens its screen through App's `onNav(tab)`, so App
 * reports the act there, the moment `activeScreen` is set. Declaring the
 * targets and reporting them is ONE object: a declared target whose act is
 * never reported is a step that can never end.
 */
import { reportsOwnAct, targetActed } from "./targets";

/** The village control that opens each screen. */
export const VILLAGE_TARGET: Readonly<Record<string, string>> = {
  shop: "nav-shop",
  character: "nav-character",
  dungeons: "nav-dungeons",
  summon: "village-summon",
};

export interface VillageTargets {
  /** `tab`'s screen is open now: its village control acted. */
  opened(tab: string): void;
  /** Stop declaring (App's teardown). */
  stop(): void;
}

/** Declare the village controls as reporting their own act, and report it. */
export function villageTargets(): VillageTargets {
  const undo = Object.values(VILLAGE_TARGET).map((id) => reportsOwnAct(id));
  return {
    opened(tab) {
      const id = VILLAGE_TARGET[tab];
      if (id) targetActed(id);
    },
    stop() {
      for (const u of undo) u();
    },
  };
}
