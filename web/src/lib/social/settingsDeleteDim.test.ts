/**
 * The delete-account confirmation's dim.
 *
 * It was a visible rectangle inside the Settings canvas. Scale.FIT leaves
 * strips of window beside that canvas whenever the window is wider than the
 * design's 1672:941, so the canvas edge showed as a translucent rectangle
 * behind the dialog — the mistake buildModal() already records. Then for a day
 * the dim moved to the wrapper's CSS and deepened the WHOLE screen while the
 * dialog was open. The developer chose no dim at all.
 *
 * Repointed at social/Settings.svelte when the window moved from Phaser to DOM
 * (2026-09-18). Both mistakes are still available in DOM — the dialog's own
 * layer could carry a scrim, or the window's could deepen while it is open —
 * so the rule is pinned where it now lives.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// From the repo, not from import.meta.url: vitest does not hand this file a
// file:// URL (same note as auraPipeline.test.ts).
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("delete-account dim", () => {
  it("lays nothing over the screen for the dialog — it has its own backdrop", () => {
    const window = read("src/lib/social/Settings.svelte");
    const dialog = window.split("{#if deleteOpen}")[1] ?? "";
    expect(dialog, "the delete dialog's own markup").toMatch(/<Stage/);
    expect(dialog).toMatch(/scrim="transparent"/);
  });

  it("does not deepen the window's own dim while the dialog is open", () => {
    // The window keeps its one ordinary backdrop (40% since 2026-09-16) —
    // a fixed colour, not one that reads `deleteOpen`.
    const window = read("src/lib/social/Settings.svelte");
    const stage = window.match(/<Stage\b[\s\S]*?>/);
    expect(stage, "the window's own Stage").not.toBeNull();
    expect(stage![0]).toMatch(/scrim="rgba\(3, 6, 14, 0\.4\)"/);
    expect(stage![0]).not.toMatch(/scrim=\{/);
  });
});
