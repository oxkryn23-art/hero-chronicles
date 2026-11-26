/**
 * A browser without WebGL is told so at the start, and how to turn it on,
 * instead of getting a game whose scenes cannot run (developer, 2026-10-04).
 */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { webglAvailable } from "./webglSupport";
import NoWebgl from "./NoWebgl.svelte";

/** A document whose canvases answer getContext with `gl`. */
function docWith(gl: unknown) {
  const calls: string[] = [];
  const doc = {
    createElement: () => ({ getContext: (type: string) => { calls.push(type); return gl; } }),
  } as unknown as Document;
  return { doc, calls };
}

describe("webglAvailable", () => {
  it("is false when the browser gives no WebGL context (jsdom gives none)", () => {
    expect(webglAvailable()).toBe(false);
    expect(webglAvailable(docWith(null).doc)).toBe(false);
  });

  it("is true when it does, and releases the probe's context at once", () => {
    const loseContext = vi.fn();
    const gl = { getExtension: (name: string) => (name === "WEBGL_lose_context" ? { loseContext } : null) };
    const { doc, calls } = docWith(gl);
    expect(webglAvailable(doc)).toBe(true);
    expect(calls[0]).toBe("webgl");
    expect(loseContext).toHaveBeenCalledTimes(1);
  });

  it("is false when asking throws", () => {
    const doc = { createElement: () => { throw new Error("no canvas"); } } as unknown as Document;
    expect(webglAvailable(doc)).toBe(false);
  });
});

describe("the no-WebGL message", () => {
  it("says what is missing and how to turn it on, and retries", async () => {
    const reload = vi.fn();
    render(NoWebgl, { props: { reload } });
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText("This game needs WebGL")).toBeTruthy();
    expect(screen.getByText(/Use graphics acceleration when available/)).toBeTruthy();
    expect(screen.getByText(/Use hardware acceleration\s+when available/)).toBeTruthy();
    await fireEvent.click(screen.getByText("Try again"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("is what the game mounts when there is no WebGL", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const src = readFileSync(resolve(process.cwd(), "src", "main.ts"), "utf8");
    expect(src).toMatch(/mount\(webglAvailable\(\) \? App : NoWebgl, /);
  });
});
