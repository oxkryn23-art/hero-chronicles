import { describe, it, expect } from "vitest";
import { killcamFor, lastDeathOf, warpAt, killcamDebtMs, killcamPace, KILLCAM_MS, KILLCAM_STOP_MS } from "./killcam";

// The rule the developer set (2026-10-09): ONCE at the end of a wave or of the
// battle, never on an ordinary kill, never when switched off; short, and it
// still reads at 3x. Shapes are the real log's: a beat is a cast and what it
// caused, the next beat starts with what the engine logged after it.
const cast = { type: "skill-used", sourceId: "ally-0", skillId: "s1", targetIds: ["enemy-1"] };
const hit = (t: string) => ({ type: "damage", sourceId: "ally-0", targetId: t, amount: 99, hitIndex: 0 });
const dies = (t: string) => ({ type: "unit-defeated", unitId: t });
const turnStart = { type: "turn-start", unitId: "enemy-2" };
const waveStart = { type: "wave-start", wave: 2, units: [] };
const battleEnd = { type: "battle-end", turn: 9, outcome: "win" };

const killingBeat = [cast, hit("enemy-1"), dies("enemy-1")];
const plainBeat = [cast, hit("enemy-1")];

describe("killcamFor - the killcam's one rule", () => {
  it("plays on the kill that ends a wave, and on the kill that ends the battle", () => {
    expect(killcamFor(killingBeat, waveStart)).toBe(true);
    expect(killcamFor(killingBeat, battleEnd)).toBe(true);
  });

  it("never on an ordinary kill - one the fight goes on after", () => {
    expect(killcamFor(killingBeat, turnStart)).toBe(false);
    expect(killcamFor(killingBeat, undefined)).toBe(false);
  });

  it("never on a wave end that killed nobody in this beat", () => {
    expect(killcamFor(plainBeat, waveStart)).toBe(false);
  });

  it("once per wave: of a whole wave's beats, only the one before wave-start plays", () => {
    const beats = [
      [cast, hit("enemy-0"), dies("enemy-0")],
      [turnStart],
      [cast, hit("enemy-1"), dies("enemy-1")],
      [waveStart],
    ];
    expect(beats.map((b, i) => killcamFor(b, beats[i + 1]?.[0]))).toEqual([false, false, true, false]);
  });

  it("fires with the hit that carries the beat's LAST death", () => {
    const first = dies("enemy-0"), last = dies("enemy-1");
    expect(lastDeathOf([cast, hit("enemy-0"), first, hit("enemy-1"), last])).toBe(last);
    expect(lastDeathOf(plainBeat)).toBeUndefined();
  });
});

describe("the hit-stop's curve", () => {
  it("short: well under 1.5 s at 1x, and back to normal time at its end", () => {
    expect(KILLCAM_MS).toBeLessThanOrEqual(1500);
    expect(warpAt(KILLCAM_MS)).toBe(1);
    expect(warpAt(-1)).toBe(1);
  });

  it("frozen on the blow, then slow, then easing back", () => {
    expect(warpAt(0)).toBe(0);
    expect(warpAt(KILLCAM_STOP_MS - 1)).toBe(0);
    expect(warpAt(KILLCAM_STOP_MS + 50)).toBeGreaterThan(0);
    expect(warpAt(KILLCAM_STOP_MS + 50)).toBeLessThan(0.5);
    expect(warpAt(KILLCAM_MS - 10)).toBeGreaterThan(0.9);
  });

  it("reads at 3x: the freeze never shrinks below 100 ms, the look never past 1.5 s", () => {
    for (const speed of [1, 2, 3]) {
      expect(KILLCAM_STOP_MS / killcamPace(speed), `freeze at ${speed}x`).toBeGreaterThanOrEqual(100);
      expect(KILLCAM_MS / killcamPace(speed), `look at ${speed}x`).toBeLessThanOrEqual(1500);
    }
    expect(killcamPace(3)).toBeLessThan(3);
  });

  it("what the look takes out of the replay is never more than the look", () => {
    expect(killcamDebtMs()).toBeGreaterThan(KILLCAM_STOP_MS - 1);
    expect(killcamDebtMs()).toBeLessThanOrEqual(KILLCAM_MS);
  });
});
