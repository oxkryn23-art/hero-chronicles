/**
 * The RNG salt and the refusal to run a real deployment without one.
 *
 * `resolveSeedSalt` takes its env explicitly so these tests never touch the
 * real `process.env` — and so the production branch can be exercised at all,
 * which under vitest is otherwise deliberately unreachable.
 */
import { describe, expect, it, vi } from "vitest";
import {
  DEV_SEED_SALT,
  MissingSeedSaltError,
  productionSignals,
  resolveSeedSalt,
} from "../../src/server/seed-salt";
import { DEFAULT_CONFIG } from "../../src/game/config";
import { Rng } from "../../src/engine/rng";

const quiet = () => {};

describe("refuses a real deployment without a salt", () => {
  it.each([
    ["NODE_ENV=production", { NODE_ENV: "production" }],
    ["REQUIRE_SESSION", { REQUIRE_SESSION: "1" }],
  ])("throws on %s", (_label, env) => {
    expect(() => resolveSeedSalt(env as NodeJS.ProcessEnv, quiet)).toThrow(MissingSeedSaltError);
  });

  it("says WHICH signal fired and how to fix it — a refusal nobody can act on is a hang", () => {
    let msg = "";
    try {
      resolveSeedSalt({ NODE_ENV: "production", REQUIRE_SESSION: "1" } as NodeJS.ProcessEnv, quiet);
    } catch (err) {
      msg = (err as Error).message;
    }
    expect(msg).toContain("NODE_ENV=production");
    expect(msg).toContain("REQUIRE_SESSION");
    expect(msg).toContain("SEED_SALT=");
    expect(msg).toContain("openssl rand");
  });

  it("accepts a salt even with every signal set", () => {
    const env = {
      NODE_ENV: "production",
      REQUIRE_SESSION: "1",
      SEED_SALT: "a-real-secret",
    } as NodeJS.ProcessEnv;
    expect(resolveSeedSalt(env, quiet)).toBe("a-real-secret");
  });

  it("does not accept whitespace as a salt", () => {
    const env = { NODE_ENV: "production", SEED_SALT: "   " } as NodeJS.ProcessEnv;
    expect(() => resolveSeedSalt(env, quiet)).toThrow(MissingSeedSaltError);
  });
});

describe("does not break a fresh clone or the tests", () => {
  it("falls back on a plain local run, loudly", () => {
    const warn = vi.fn();
    expect(resolveSeedSalt({} as NodeJS.ProcessEnv, warn)).toBe(DEV_SEED_SALT);
    expect(warn).toHaveBeenCalledOnce();
    // The warning has to say what is actually wrong, not just that something is.
    expect(warn.mock.calls[0]![0]).toContain("SEED_SALT");
    expect(warn.mock.calls[0]![0]).toContain("predictable");
  });

  it("under vitest it neither throws nor warns, even with a production signal", () => {
    const warn = vi.fn();
    const env = { VITEST: "1", NODE_ENV: "production" } as NodeJS.ProcessEnv;
    expect(resolveSeedSalt(env, warn)).toBe(DEV_SEED_SALT);
    expect(warn).not.toHaveBeenCalled();
  });

  it("DEFAULT_CONFIG keeps an empty salt, so nothing that builds its own config moves", () => {
    // Tests construct configs straight from DEFAULT_CONFIG; the override lives
    // in the server layer (world.ts) precisely so they stay reproducible.
    expect(DEFAULT_CONFIG.seedSalt).toBe("");
  });

  it("productionSignals names them all and nothing else", () => {
    expect(productionSignals({} as NodeJS.ProcessEnv)).toEqual([]);
    expect(
      productionSignals({ NODE_ENV: "development", DEV_TOOLS: "1", PORT: "8787" } as NodeJS.ProcessEnv),
    ).toEqual([]);
    expect(
      productionSignals({ NODE_ENV: "production", REQUIRE_SESSION: "1" } as NodeJS.ProcessEnv),
    ).toEqual(["NODE_ENV=production", "REQUIRE_SESSION"]);
  });
});

describe("the salt actually changes outcomes", () => {
  it("two salts give different rolls for the SAME account and counter", () => {
    // The exact shape every seed in the game uses (summon.ts:64).
    const seedFor = (salt: string) => `${salt}:guest:abc:summon:0`;
    const a = new Rng(seedFor("salt-one"));
    const b = new Rng(seedFor("salt-two"));
    const rollsA = [a.int(1000), a.int(1000), a.int(1000)];
    const rollsB = [b.int(1000), b.int(1000), b.int(1000)];
    expect(rollsA).not.toEqual(rollsB);

    // ...and the same salt is still reproducible, which is what replays and
    // seeded balance tests depend on.
    const c = new Rng(seedFor("salt-one"));
    expect([c.int(1000), c.int(1000), c.int(1000)]).toEqual(rollsA);
  });

  it("an EMPTY salt leaves the seed fully determined by the id and the counter", () => {
    // This is the defect being fixed, stated as a test so it cannot come back
    // unnoticed: with no salt, anyone who knows the id can reproduce the roll.
    const attacker = new Rng(`:guest:abc:summon:0`);
    const server = new Rng(`${""}:guest:abc:summon:0`);
    expect(attacker.int(1000)).toBe(server.int(1000));
  });
});
