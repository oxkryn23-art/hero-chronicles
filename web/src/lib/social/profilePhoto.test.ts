/**
 * The profile photo: where its errors go, and where the photo shows.
 *
 * An upload error ("That file isn't an image.") was the profile's small
 * grey-blue status line under the button, styled exactly like "Photo updated.".
 * And the village player card never showed the uploaded photo at all — it was
 * a hard-coded placeholder.
 *
 * These read the SOURCE rather than rendering anything: what they pin is where
 * a value is ROUTED, which is a property of the wiring rather than of any one
 * rendered frame. Repointed at social/Profile.svelte when the window moved
 * from Phaser to DOM (2026-09-18) — the window changed, the rules did not.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// From the repo, not from import.meta.url: vitest does not hand this file a
// file:// URL (same note as auraPipeline.test.ts).
const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

describe("profile photo", () => {
  it("sends a failed upload to App's ErrorToast, not to the window's status line", () => {
    const window = read("src/lib/social/Profile.svelte");
    const handler = window.match(/async function pickAvatar\(\) \{([\s\S]*?)\n  \}/);
    expect(handler, "pickAvatar").not.toBeNull();
    const failure = handler![1]!.split("} catch (e) {")[1] ?? "";
    expect(failure).toMatch(/onError\(/);
    expect(failure).not.toMatch(/actionNote = e/);

    const app = read("src/App.svelte");
    expect(app).toMatch(/<Profile[\s\S]{0,700}?onError=\{\(message\) => \(error = playerError\(message\)\)\}/);
  });

  it("puts the progress line beside the button, centred on it", () => {
    // Under the button it sat against the stat cards and was easy to miss.
    const window = read("src/lib/social/Profile.svelte");
    expect(window).toMatch(/x=\{ACTION\.x \+ ACTION\.w \+ ACTION\.noteGap\}/);
    expect(window).toMatch(/text=\{actionNote\}[\s\S]{0,120}?baseline="middle"/);
  });

  it("shows the uploaded photo on the village card, with the placeholder only as a fallback", () => {
    const world = read("src/lib/World.svelte");
    expect(world).toMatch(/<img class="ppic" src=\{account\.avatarUrl \?\? "\/hud\/profile\.png"\}/);
    // The unfinished generated-avatar leftovers nothing read.
    expect(world).not.toMatch(/avatarHue|const initial\b/);
  });

  it("shows the uploaded photo on the profile itself, over the generic one", () => {
    // The window prefers a freshly uploaded url, then the account's stored
    // one, and only then the generic picture.
    const window = read("src/lib/social/Profile.svelte");
    expect(window).toMatch(/photoUrl \?\?[\s\S]{0,120}?avatarUrl[\s\S]{0,60}?"\/hud\/profile\.png"/);
  });
});
