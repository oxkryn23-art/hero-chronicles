/**
 * The chest's sound against its animation (2026-10-03), from the same numbers
 * the scene and the reward screen use: the creak sits on the lid, the glow
 * starts as the lid opens, and the gold can never count over the glow.
 *
 * The creak's window in the file is measured, not chosen: sfx_chest_open.ogg
 * has a thump to 0.05 s and the creak to ~0.70 s (levels.ts CUE_CLIP).
 */
import { describe, expect, it } from "vitest";
import { CUE_CLIP } from "./audio/levels";
import { AFTER_CHEST_SOUND_MS, CREAK_DELAY_MS, LID_END_MS, LID_START_MS, OPENED_MS, SQUASH_MS } from "./chestTiming";

const creak = CUE_CLIP["reward.chest"]!;
const glow = CUE_CLIP["reward.chest.glow"]!;
const CREAK_STARTS_IN_FILE_S = 0.05;
/** How far the creak may lead or trail the lid, in ms. */
const SLACK_MS = 80;

describe("the chest's sound on its animation", () => {
  it("the thump lands on the squash", () => {
    expect(CREAK_DELAY_MS).toBeGreaterThanOrEqual(SQUASH_MS - SLACK_MS);
    expect(CREAK_DELAY_MS).toBeLessThanOrEqual(2 * SQUASH_MS);
  });

  it("the creak starts and ends with the lid", () => {
    const creakStart = CREAK_DELAY_MS + CREAK_STARTS_IN_FILE_S * 1000;
    const creakEnd = CREAK_DELAY_MS + creak.duration * 1000;
    expect(Math.abs(creakStart - LID_START_MS)).toBeLessThanOrEqual(SLACK_MS);
    expect(Math.abs(creakEnd - LID_END_MS)).toBeLessThanOrEqual(SLACK_MS);
  });

  it("the glow is over before the gold can start", () => {
    // the glow starts when the lid is open; the gold at the earliest when the
    // panel is in (450 ms after the scene says opened), and the scene's own
    // wait (ChestReward.reveal) adds AFTER_CHEST_SOUND_MS on top of the glow
    const glowEnd = LID_END_MS + glow.duration * 1000;
    const earliestGold = OPENED_MS + 450;
    expect(glowEnd + AFTER_CHEST_SOUND_MS).toBeLessThanOrEqual(earliestGold);
  });

  it("the lid moves longer than it used to (240-460 ms, 220 ms of travel)", () => {
    expect(LID_END_MS - LID_START_MS).toBeGreaterThan(220);
  });
});
