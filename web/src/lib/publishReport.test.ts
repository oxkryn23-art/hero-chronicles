/**
 * PUBLISHING MUST NOT CLAIM SUCCESS IT DID NOT HAVE.
 *
 * The scene the developer authors only becomes real once the SERVER has it:
 * the local write is per-browser, per-origin, and a battle opened anywhere
 * else sees nothing. For a long time the server call ended in
 * `.catch(() => {})` and the status line said "published official scene"
 * whatever happened — so a whole authoring session was lost with the tool
 * reporting success the entire time.
 *
 * makeLive() lives in SpriteLab.svelte's instance scope, so this reads the
 * rule out of the file. That is worth doing rather than skipping: what is
 * being asserted is that certain code SHAPES are gone (a swallowed catch, an
 * unconditional "published") and certain ones are present — and those are
 * exactly the things a future edit would quietly undo.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// From the working directory, not import.meta.url: vitest does not hand this
// file a file:// URL (the same note phaserRendering.test.ts carries).
const read = (p: string) => readFileSync(resolve(process.cwd(), "src", p), "utf8");
const lab = read("lib/SpriteLab.svelte");
const makeLive = lab.slice(lab.indexOf("async function makeLive"), lab.indexOf("// ---- EXPORT TO CONFIG"));
const renderAll = lab.slice(lab.indexOf("async function renderAndSaveAll"), lab.indexOf("function useVersion"));

describe("the publish path", () => {
  it("has a makeLive and a renderAndSaveAll to read", () => {
    // Without this every assertion below passes over an empty string.
    expect(makeLive.length).toBeGreaterThan(400);
    expect(renderAll.length).toBeGreaterThan(200);
  });

  it("never swallows the server call", () => {
    // The exact shape that hid the failure. `.catch(() => {})` on the publish
    // is what made "published" a lie.
    expect(makeLive).not.toMatch(/publishOfficialScene\([^)]*\)\s*\.catch\(\s*\(\s*\)\s*=>\s*\{\s*\}\s*\)/);
    expect(lab).not.toContain("gameApi.publishOfficialScene(sceneKey, scene).catch(() => {});");
  });

  it("awaits the server and reports its status and text on failure", () => {
    expect(makeLive).toContain("res = await gameApi.patchOfficialScene(sceneKey, patch);");
    expect(makeLive).toContain("HTTP ${err.status}");
    expect(makeLive).toContain('reason: "error"');
    expect(makeLive).toContain("NOT published to the server");
  });

  it("reads the scene back before calling it live", () => {
    // A 200 is the server accepting the request, not the scene being there.
    expect(makeLive).toContain("await gameApi.officialScenes();");
    expect(makeLive).toContain("back.savedAt === res.scene.savedAt");
    expect(makeLive).toContain("verified");
    expect(makeLive).toContain("read back OK");
    expect(makeLive).toContain("could NOT read it back");
  });

  it("returns cancelled rather than succeeding when the developer says no", () => {
    expect(makeLive).toContain('return { ok: false, reason: "cancelled" };');
    expect(makeLive).toContain("Not published (cancelled)");
  });

  it("every exit from makeLive is one of the four results", () => {
    const returns = makeLive.match(/return \{ ok: (true|false)[^}]*\}/g) ?? [];
    expect(returns.length).toBe(4);
    expect(returns.some((r) => r.includes("ok: true"))).toBe(true);
    expect(returns.filter((r) => r.includes("ok: false")).length).toBe(3);
  });

  // round 4: Make live sends what changed here, never this browser's whole copy
  it("publishes a patch of what changed, and caches what the server answered", () => {
    expect(makeLive).toContain("publishPatch(layout, readUnpublished()[sceneKey], checked && !existing)");
    expect(makeLive).toContain("publishOfficialScene(sceneKey, res.scene as unknown as OfficialScene);");
    expect(makeLive).toContain('return { ok: false, reason: "unchanged" };');
    expect(lab).not.toContain("withCarriedSizes");
    expect(lab).not.toMatch(/gameApi\.publishOfficialScene/);
  });
});

describe("what the developer is told", () => {
  it("says PUBLISHED only when the server confirmed it", () => {
    // The word that matters, and the condition it now hangs off.
    expect(renderAll).toContain("published.ok");
    expect(renderAll).toContain("published.verified");
    expect(renderAll).toContain("PUBLISHED ${where} (server confirmed)");
    // and the old unconditional line is gone
    expect(lab).not.toContain("+ published official scene for Loc");
  });

  it("says why, when it did not", () => {
    expect(renderAll).toContain("NOT published (cancelled)");
    expect(renderAll).toContain("NOT published: ${published.text}");
    expect(renderAll).toContain("nothing changed to publish at ${where}");
    expect(renderAll).toContain("could not read it back");
  });

  it("does not report at all until makeLive has answered", () => {
    // `await`, not fire-and-forget: the status line is written from the result.
    expect(renderAll).toContain("const published = await makeLive();");
    // the FINAL status line — the earlier ones are "Rendering + saving..." and
    // the no-figures refusal, both of which legitimately come first
    expect(renderAll.indexOf("const published = await makeLive();"))
      .toBeLessThan(renderAll.lastIndexOf("renderStatus ="));
  });
});

describe("a second stack can be run beside the developer's", () => {
  // Verifying anything that WRITES scenes must not write into the server the
  // developer is playing on. Both ends of a throwaway stack are env-overridable
  // now; the defaults are what they always were.
  const cfg = readFileSync(resolve(process.cwd(), "vite.config.ts"), "utf8");

  it("the dev port and the API target both come from the environment", () => {
    expect(cfg).toContain("process.env.VITE_DEV_PORT ?? 5173");
    expect(cfg).toContain('process.env.VITE_API_TARGET ?? "http://127.0.0.1:8787"');
  });

  it("and default to exactly what they did before", () => {
    expect(cfg).toContain("5173");
    expect(cfg).toContain("http://127.0.0.1:8787");
  });
});
