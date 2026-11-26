/**
 * Whether this server runs with the dev tools, and the refusal to run a real
 * deployment with them.
 *
 * The dev routes grant the CALLER 1M gold and 500+500
 * scrolls per request, hand out sessions without a password, arm guaranteed
 * crits and rewrite the enemy rosters everyone fights (index.ts, world.ts).
 * Two ways that used to reach production:
 *
 *  - the flag was read as presence (`!!process.env.DEV_TOOLS`), so
 *    `DEV_TOOLS=0` or `DEV_TOOLS=false` switched everything ON;
 *  - nothing refused to start with it next to a production signal.
 *
 * Now only `1` or `true` switch it on, and any other value is off with a
 * warning. With any production signal (seed-salt.ts `productionSignals`:
 * NODE_ENV=production, REQUIRE_SESSION) the server
 * refuses to start - the same stance as a missing SEED_SALT. Under vitest it
 * never refuses, so tests that boot the server with DEV_TOOLS keep working;
 * the refusal itself is tested through the explicit `env` argument.
 *
 * Resolved in world.ts, AFTER it loads `.env` - not as a constant here, which
 * an import would evaluate before the file is read.
 */
import { productionSignals } from "./seed-salt";

export class DevToolsInProductionError extends Error {
  override readonly name = "DevToolsInProductionError";
}

export function resolveDevTools(
  env: NodeJS.ProcessEnv = process.env,
  warn: (msg: string) => void = console.warn,
): boolean {
  const raw = env.DEV_TOOLS?.trim().toLowerCase();
  if (!raw) return false;
  if (raw !== "1" && raw !== "true") {
    warn(`⚠  DEV_TOOLS=${env.DEV_TOOLS} is not "1" or "true" — dev tools stay OFF.`);
    return false;
  }
  const signals = productionSignals(env);
  if (signals.length > 0 && !env.VITEST) {
    throw new DevToolsInProductionError(
      `DEV_TOOLS is on, and this looks like a real deployment (${signals.join(", ")}).\n\n` +
        "The dev routes grant any caller a million gold, log in\n" +
        "without a password and change the battles every player fights.\n\n" +
        "Remove DEV_TOOLS from this server's environment and start again.",
    );
  }
  return true;
}

/**
 * Whether the Daily Shop rolls the SHOWCASE spread (dailyShop.ts) instead of
 * the production odds. Its own explicit switch, `DAILY_SHOP_SHOWCASE=1`, and
 * only on a dev-tools server (the designer, 2026-10-12): it used to follow
 * DEV_TOOLS alone, so no dev server ever showed the odds a player gets.
 */
export function resolveShopShowcase(devTools: boolean, env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.DAILY_SHOP_SHOWCASE?.trim().toLowerCase();
  return devTools && (raw === "1" || raw === "true");
}
