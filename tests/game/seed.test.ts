import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { seedFor } from "../../src/game/seed";

describe("seedFor", () => {
  it("is HMAC-SHA512 keyed on the salt, over the joined parts, first 128 bits", () => {
    // Checked against node's own HMAC, not against a value this file computed.
    const salt = "a-long-server-secret-".repeat(10); // longer than one SHA-512 block
    for (const s of ["", "short", salt]) {
      const expected = createHmac("sha512", s).update("acc-1:summon:7").digest("hex").slice(0, 32);
      expect(seedFor(s, "acc-1", "summon", 7)).toBe(expected);
    }
  });

  it("is deterministic, and differs by salt and by every part", () => {
    expect(seedFor("x", "a", 1)).toBe(seedFor("x", "a", 1));
    expect(seedFor("x", "a", 1)).not.toBe(seedFor("y", "a", 1));
    expect(seedFor("x", "a", 1)).not.toBe(seedFor("x", "a", 2));
    expect(seedFor("x", "a", 1)).not.toBe(seedFor("x", "b", 1));
  });

  it("never contains the salt", () => {
    const salt = "0123456789abcdef";
    expect(seedFor(salt, "p", "run", 0, "loot")).not.toContain(salt);
  });
});
