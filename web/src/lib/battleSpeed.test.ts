/**
 * The Arena's battle speed is its own (battleSpeed.ts, 2026-10-17): 2x on a
 * fresh profile in every PvP mode, 1x in a dungeon, and a change in one never
 * reaches the other. The server's turn clock is sized for the Arena's default.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { PVE_DEFAULT_SPEED, PVP_DEFAULT_SPEED, readSpeed, writeSpeed } from "./battleSpeed";
import { DEFAULT_CONFIG } from "../../../src/game/config";

beforeEach(() => localStorage.clear());

describe("the battle speed", () => {
  it("starts at 2x in the Arena and 1x in a dungeon on a fresh profile", () => {
    expect(readSpeed("pvp")).toBe(2);
    expect(readSpeed("pve")).toBe(1);
  });

  it("keeps the Arena's and the dungeons' apart, both ways", () => {
    writeSpeed("pve", 3);
    expect(readSpeed("pvp")).toBe(2);
    writeSpeed("pvp", 1);
    expect(readSpeed("pve")).toBe(3);
    expect(readSpeed("pvp")).toBe(1);
    // and survives a reload: it is read back from storage, not held in memory
    expect(localStorage.length).toBe(2);
  });

  it("ignores a stored value that is not a speed", () => {
    localStorage.setItem("hc_speed_pvp", "7");
    localStorage.setItem("hc_speed", "abc");
    expect(readSpeed("pvp")).toBe(PVP_DEFAULT_SPEED);
    expect(readSpeed("pve")).toBe(PVE_DEFAULT_SPEED);
  });

  it("is the speed the server's turn clock allows for", () => {
    expect(DEFAULT_CONFIG.pvp.live.turnAllowance.atSpeed).toBe(PVP_DEFAULT_SPEED);
  });
});
