/**
 * Paints queued together run one a frame, in order (paintTurns.ts) - the Shop's and the chest's glows
 * no longer land as one long task.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { paintInTurn } from "./paintTurns";

afterEach(() => vi.unstubAllGlobals());

describe("one paint a frame", () => {
  it("each paint waits for a frame of its own, in the order they were asked", async () => {
    const frames: (() => void)[] = [];
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => { frames.push(fn); return frames.length; });
    const ran: string[] = [];
    const a = paintInTurn(() => { ran.push("a"); return 1; });
    const b = paintInTurn(() => { ran.push("b"); return 2; });
    await Promise.resolve();
    expect(ran).toEqual([]);
    frames.shift()!();
    expect(await a).toBe(1);
    expect(ran).toEqual(["a"]);
    await vi.waitFor(() => expect(frames.length).toBe(1));
    frames.shift()!();
    expect(await b).toBe(2);
    expect(ran).toEqual(["a", "b"]);
  });

  it("a paint that throws rejects its own turn and not the next", async () => {
    vi.stubGlobal("requestAnimationFrame", (fn: () => void) => { setTimeout(fn, 0); return 1; });
    const bad = paintInTurn(() => { throw new Error("no frame image"); });
    const good = paintInTurn(() => "ok");
    await expect(bad).rejects.toThrow("no frame image");
    expect(await good).toBe("ok");
  });
});
