/**
 * Child-process probe for `env-file-isolation.test.ts`. Not a test file (vitest
 * only collects `*.test.ts`) — it is the thing that test spawns.
 *
 * Its working directory is a throwaway one holding a `.env` with `DEV_TOOLS=1`,
 * standing in for the designer's own. It then does exactly what the gate tests
 * do — clear the variable, import the server world — and prints the flag the
 * server actually resolved, so the parent can assert on it.
 *
 * With `SKIP_DOTENV=1` in its environment (what vitest.config.ts gives every
 * test) it must print `false`: `.env` ignored. Run WITHOUT it, it prints
 * `true`, and that is what makes the first case mean something: the `.env` was
 * readable and reachable all along, and the switch is the only thing holding it
 * back.
 */
export {}; // a module, so the dynamic import below can be top-level awaited

delete process.env.DEV_TOOLS;

const { DEV_TOOLS } = await import("../../src/server/world");
console.log(`PROBE DEV_TOOLS=${DEV_TOOLS}`);

// world.ts boots persistence and a crash reporter; its timers are unref()'d, so
// this normally exits on its own. Leave nothing to chance in a test's child
// process: give stdout a moment, then go. unref()'d, so it never delays an exit
// that would have happened anyway.
setTimeout(() => process.exit(0), 1500).unref();
