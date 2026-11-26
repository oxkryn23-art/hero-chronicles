/**
 * The RNG salt, and the refusal to run a real deployment without one.
 *
 * WHY IT MATTERS. Every seed in the game is keyed on it —
 * `seedFor(seedSalt, account.id, ..., nonce)` (seed.ts, an HMAC, so a seed
 * that reaches a player does not reveal the salt) — summons (`summon.ts`), loot and
 * battles (`run.ts`), gear upgrade and sell, hero sell, casual PvP, guild
 * wars. With an empty salt a seed is determined by the account id and a small
 * counter, and the counter is not hidden either (`pity` ships in
 * `GET /api/account`). The only thing standing between a player and
 * precomputing every summon before spending is that they cannot see their own
 * account id — an accident of how ids are built, not a defence.
 *
 * WHY IT LIVES HERE AND NOT IN `config.ts`. `config.ts` is imported by the WEB
 * CLIENT (see `web/src/lib/SpriteLab.svelte`), so it must not touch
 * `process.env` — and a salt in a client bundle would not be a secret anyway.
 * The server overrides `config.seedSalt` at boot; every service reads the
 * config it is handed, so nothing else changes.
 *
 * WHAT COUNTS AS PRODUCTION. This project has no `NODE_ENV` convention at all
 * (grep: one mention, in a test comment) — features are gated by their own env
 * vars instead. So rather than invent a single flag that a deploy could forget
 * to set — failing OPEN, silently, which is exactly how the empty salt
 * survived this long — this treats several independent signals as "not a
 * laptop", and any one of them is enough to refuse:
 *
 *   NODE_ENV=production   the ecosystem convention; most hosts set it
 *   REQUIRE_SESSION       already documented as the production session flag
 *
 * A fresh clone has none of them and starts fine on a loud dev fallback, which
 * is the other half of the requirement. Under vitest it never refuses.
 */

/**
 * The dev fallback. Deterministic, so dev runs and any test that boots the
 * server stay reproducible — and named so that it is obvious in a log, a
 * stack trace or a debug dump that this is not a real salt.
 */
export const DEV_SEED_SALT = "dev-only-insecure-seed-salt";

/** Env vars that mean "this is a real deployment". Any one is enough. */
const PRODUCTION_SIGNALS = ["REQUIRE_SESSION"] as const;

export class MissingSeedSaltError extends Error {
  override readonly name = "MissingSeedSaltError";
}

/** Which signals fired, if any — exported so the message can name them. */
export function productionSignals(env: NodeJS.ProcessEnv = process.env): string[] {
  const hits: string[] = [];
  if (env.NODE_ENV === "production") hits.push("NODE_ENV=production");
  for (const key of PRODUCTION_SIGNALS) if (env[key]) hits.push(key);
  return hits;
}

/**
 * The salt to run with. Throws instead of returning a weak one when any
 * production signal is present — the same stance as a corrupt snapshot:
 * refusing is what keeps the problem visible instead of quietly shipping.
 *
 * A `warn` hook keeps this testable without swallowing console output.
 */
export function resolveSeedSalt(
  env: NodeJS.ProcessEnv = process.env,
  warn: (msg: string) => void = console.warn,
): string {
  const salt = env.SEED_SALT?.trim();
  if (salt) return salt;

  const signals = productionSignals(env);
  if (signals.length > 0 && !env.VITEST) {
    throw new MissingSeedSaltError(
      `SEED_SALT is not set, and this looks like a real deployment (${signals.join(", ")}).\n\n` +
        "Every RNG seed in the game is derived from it, so without one a player who\n" +
        "learns their own account id can predict summons, loot and gear rolls before\n" +
        "spending.\n\n" +
        "Set SEED_SALT to a long random server-only secret and start again:\n" +
        "  SEED_SALT=$(openssl rand -hex 32)\n\n" +
        "Set it BEFORE launch and do not change it afterwards: it only affects seeds\n" +
        "derived after the change (stored replays keep their own logs, and an\n" +
        "in-flight battle keeps the seed it started with), but gear sell prices are\n" +
        "recomputed on every read and would visibly move.",
    );
  }

  if (!env.VITEST) {
    warn(
      "⚠  SEED_SALT is not set — running on the DEV fallback. Every summon, drop and\n" +
        "   gear roll is predictable from an account id. Never run a real deployment\n" +
        "   like this; set SEED_SALT to a long random secret.",
    );
  }
  return DEV_SEED_SALT;
}
