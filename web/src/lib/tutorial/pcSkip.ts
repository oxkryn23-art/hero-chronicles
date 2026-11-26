/**
 * On the PC layout the tutorial passes over the steps its Heroes window has
 * nothing for (TutorialStep.skipOnPc). The phone keeps the Heroes/Equipment
 * pair, where "Equipment" is a tab that opens the second screen; the PC
 * window (equipment/PcHeroes.svelte) shows the paperdoll beside the hero, so
 * there is nothing to open. The client completes such a step itself and
 * draws nothing for it.
 *
 * `pcHeroes` is App's own answer to "is the Heroes window the PC one?", the
 * same flag that decides which screens open - never the window size alone.
 */
export function skippedOnPc(step: { skipOnPc?: boolean } | null | undefined, pcHeroes: boolean): boolean {
  return pcHeroes && step?.skipOnPc === true;
}
