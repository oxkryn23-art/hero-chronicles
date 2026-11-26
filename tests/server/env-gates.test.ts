/**
 * `DEV_TOOLS` and `REQUIRE_SESSION` — proof that the two production env flags
 * actually gate what they claim to.
 *
 * WHY THIS EXISTS. Both are deploy-time settings, but that does not make them
 * safe to leave untested: `src/server/index.ts` has TWO separate
 * `if (DEV_TOOLS)` blocks (one around the battle/dev routes, one around the
 * official-scene writes), so a dev route added outside either one ships to
 * production with nobody noticing. One of the routes inside them is
 * `POST /api/dev/login` — an auth bypass if it ever leaks out.
 *
 * HOW IT ENUMERATES, since a hand-written list of paths would rot: the gated
 * set is COMPUTED — import the app twice, once with the flag and once
 * without, and diff `app.routes`. That is the set the flag really controls,
 * derived from the live router, not declared here.
 *
 * The one place a literal list survives, and why: the gated routes have no
 * shared naming convention. Five are `/api/dev/*` and two are
 * `dev-sethp1`/`dev-forcecrit`, but `POST /api/battles/:id/instakill` and the
 * two `/api/official-scenes` writes contain no marker at all — no predicate
 * can recognise them. So there are two complementary assertions: a
 * NAME-BASED one that needs no list and catches a new `dev`-ish route added
 * outside a block, and a PINNED SNAPSHOT that catches the opposite and more
 * dangerous direction — a route silently LEAVING a block. Adding a route to
 * a block fails the snapshot too, on purpose: it should be a conscious edit.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Importing the server module calls serve() at the top level. Mocked to a
// no-op so the test never binds a port (and so it can be imported twice).
// `@hono/node-server/serve-static` is a DIFFERENT specifier and is untouched.
vi.mock("@hono/node-server", () => ({ serve: () => ({ close() {} }) }));

// Every import of the server boots the whole of it — routes, world,
// persistence — and this file does that SIX times: twice in the DEV_TOOLS
// beforeAll, once in the REQUIRE_SESSION beforeAll, and once inside each of
// three tests (the 404 check and both TRUSTED_PROXY cases). Quiet,
// the file takes ~3.3 s; with a web build and another suite alongside it
// measured up to 7.1 s, against vitest's defaults of 10 s for a hook and 5 s
// for a test. It timed out three times in a row once (2026-09-17) and could
// not be reproduced afterwards — a thin margin, not a known defect. 30 s for
// this file only, so a slow machine or a loaded CI runner does not fail it.
vi.setConfig({ hookTimeout: 30_000, testTimeout: 30_000 });

let dataDir: string;

beforeAll(() => {
  // The module boots a real world at import (persistence.load()/start()).
  // Point it at a throwaway dir so it can never read or write the dev
  // .data/state.json. Its flush interval is unref()'d, so it can't keep
  // vitest alive.
  dataDir = mkdtempSync(join(tmpdir(), "envgate-"));
  process.env.DATA_DIR = dataDir;
});

afterAll(() => {
  delete process.env.DATA_DIR;
  delete process.env.DEV_TOOLS;
  delete process.env.REQUIRE_SESSION;
  delete process.env.TRUSTED_PROXY;
  rmSync(dataDir, { recursive: true, force: true });
});

type Route = { method: string; path: string };
const sig = (r: Route) => `${r.method} ${r.path}`;

async function loadRoutes(devTools: boolean): Promise<Set<string>> {
  vi.resetModules();
  if (devTools) process.env.DEV_TOOLS = "1";
  else delete process.env.DEV_TOOLS;
  const { app } = await import("../../src/server/index");
  return new Set((app.routes as Route[]).map(sig));
}

describe("DEV_TOOLS gates every dev-only route", () => {
  let off: Set<string>;
  let on: Set<string>;
  let gated: string[];

  beforeAll(async () => {
    off = await loadRoutes(false);
    on = await loadRoutes(true);
    gated = [...on].filter((r) => !off.has(r)).sort();
  });

  // The ranked queue bot, "Training Bot" (pvp-live.ts QueueBotConfig), pairs
  // a lone player with a copy of their own team. Until 2026-10-28 it existed
  // only with the flag, so on a live server a player alone in the queue was
  // never paired; now every server has it - its matches
  // pay nothing - and the flag only shortens the wait.
  it("the ranked queue bot is on every server; the flag only shortens its wait", async () => {
    const { DEFAULT_CONFIG } = await import("../../src/game/config");
    for (const devTools of [false, true]) {
      vi.resetModules();
      if (devTools) process.env.DEV_TOOLS = "1";
      else delete process.env.DEV_TOOLS;
      const { livePvp } = await import("../../src/server/world");
      expect(livePvp.queueBotAfterMs(), `DEV_TOOLS ${devTools}`).toBe(devTools ? 6_000 : DEFAULT_CONFIG.pvp.live.queueBot.afterMs);
    }
  });

  it("actually gates something — the diff is not empty", () => {
    // Without this, every assertion below would pass vacuously if the flag
    // stopped doing anything at all.
    expect(gated.length).toBeGreaterThan(0);
  });

  // No list: whatever the router holds, anything that NAMES itself dev must
  // be behind the flag. This is what catches a sixth /api/dev/* route (or a
  // new dev-* battle route) registered outside either block.
  it("no route with `dev` in its path is reachable without the flag", () => {
    const leaked = [...off].filter((r) => /\/dev|dev-/.test(r));
    expect(leaked, "dev-named route reachable in production").toEqual([]);
  });

  // The pin. Its job is the direction a name check cannot see: a route
  // dropping OUT of a block. instakill and the official-scene writes have no
  // marker in their paths at all.
  it("gates exactly these routes", () => {
    expect(gated).toEqual([
      "DELETE /api/official-scenes/:key",
      "GET /bg/official/*",
      "POST /api/battles/:id/dev-forcecrit",
      "POST /api/battles/:id/dev-sethp1",
      "POST /api/battles/:id/instakill",
      "POST /api/dev/grant",
      "POST /api/dev/grant-gear",
      "POST /api/dev/login",
      "POST /api/dev/reset-regions",
      "POST /api/dev/reset-tutorial",
      "POST /api/dev/social-fixtures",
      "POST /api/dev/sync-backgrounds",
      "POST /api/official-scenes",
      "POST /api/official-scenes/patch",
      "POST /api/pvp/casual/:id/dev-end",
      "POST /api/pvp/ranked/:id/dev-end",
    ]);
  });

  it("reading official scenes stays public — only the writes are gated", () => {
    // The asymmetry is deliberate (the client reads published scenes at boot),
    // and worth pinning so a future "gate the whole resource" edit is a
    // conscious one.
    expect(off.has("GET /api/official-scenes")).toBe(true);
  });

  it("a gated route really 404s without the flag, not just missing from the table", async () => {
    vi.resetModules();
    delete process.env.DEV_TOOLS;
    const { app } = await import("../../src/server/index");
    // With a real session: a session-less request is now refused (401) before
    // routing, which would say nothing about whether the route exists.
    const { token } = (await (await app.request("/api/auth/guest", { method: "POST", headers: { "content-type": "application/json" } })).json()) as { token: string };
    const res = await app.request("/api/dev/grant", { method: "POST", headers: { "x-session": token } });
    expect(res.status).toBe(404);
  });
});

describe("REQUIRE_SESSION removes the demo-account fallback", () => {
  // Read per-request (`process.env.REQUIRE_SESSION` inside the middleware),
  // unlike DEV_TOOLS — so one imported app can be tested both ways.
  let app: (typeof import("../../src/server/index"))["app"];

  beforeAll(async () => {
    vi.resetModules();
    delete process.env.DEV_TOOLS;
    ({ app } = await import("../../src/server/index"));
  });

  it("without the flag, a session-less request is rejected too - no DEV_TOOLS, no demo fallback", async () => {
    delete process.env.REQUIRE_SESSION;
    const res = await app.request("/api/account");
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: "SESSION_REQUIRED" });
  });

  it("with the flag, a session-less request is rejected", async () => {
    process.env.REQUIRE_SESSION = "1";
    const res = await app.request("/api/account");
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: "SESSION_REQUIRED" });
  });

  it("health stays reachable either way — it runs before the session check", async () => {
    process.env.REQUIRE_SESSION = "1";
    expect((await app.request("/api/health")).status).toBe(200);
  });

  it("an INVALID session token is rejected whether the flag is set or not", async () => {
    for (const flag of [undefined, "1"]) {
      if (flag) process.env.REQUIRE_SESSION = flag;
      else delete process.env.REQUIRE_SESSION;
      const res = await app.request("/api/account", { headers: { "x-session": "nope" } });
      expect(res.status, `REQUIRE_SESSION=${flag}`).toBe(401);
      expect(await res.json()).toMatchObject({ code: "SESSION_INVALID" });
    }
  });
});

describe("TRUSTED_PROXY decides whether x-forwarded-for keys the guest limiter", () => {
  // End-to-end over the REAL app, not the unit under rateLimiter.test.ts: this
  // is the regression test for the measured 30,530 guest accounts/minute — a
  // flood that worked by rotating one header.
  //
  // The guest limiter allows 30/min per key. Under `app.request()` there is no
  // real socket, so the untrusted path keys every request as "anon" — one
  // shared bucket, exactly as intended for an unidentifiable client. What the
  // header must NOT do is split that bucket.
  const GUEST_MAX = 30;

  async function loadApp(trusted: boolean) {
    vi.resetModules();
    delete process.env.DEV_TOOLS;
    delete process.env.REQUIRE_SESSION;
    if (trusted) process.env.TRUSTED_PROXY = "1";
    else delete process.env.TRUSTED_PROXY;
    const { app } = await import("../../src/server/index");
    return app;
  }

  const guest = (app: Awaited<ReturnType<typeof loadApp>>, ip: string) =>
    app.request("/api/auth/guest", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
    });

  it("WITHOUT the flag: rotating the header does NOT get a fresh bucket", async () => {
    const app = await loadApp(false);
    // Exhaust the bucket with one header value...
    for (let i = 0; i < GUEST_MAX; i++) {
      const res = await guest(app, "1.1.1.1");
      expect(res.status, `warmup ${i}`).not.toBe(429);
    }
    // ...then switch header. Same bucket -> still refused.
    expect((await guest(app, "1.1.1.1")).status).toBe(429);
    expect((await guest(app, "9.9.9.9")).status).toBe(429);
    expect((await guest(app, "2.2.2.2")).status).toBe(429);
  });

  it("WITH the flag: rotating a spoofed FIRST entry in front of the proxy's does NOT get a fresh bucket", async () => {
    // What a client behind an appending proxy (nginx, Cloudflare) actually
    // sends through: its own claim first, the proxy's entry last.
    const app = await loadApp(true);
    for (let i = 0; i < GUEST_MAX; i++) {
      const res = await guest(app, `${i}.0.0.1, 8.8.8.8`);
      expect(res.status, `warmup ${i}`).not.toBe(429);
    }
    expect((await guest(app, "77.0.0.1, 8.8.8.8")).status).toBe(429);
  });

  it("WITH the flag: a different header value gets its own bucket", async () => {
    const app = await loadApp(true);
    for (let i = 0; i < GUEST_MAX; i++) {
      const res = await guest(app, "1.1.1.1");
      expect(res.status, `warmup ${i}`).not.toBe(429);
    }
    expect((await guest(app, "1.1.1.1")).status).toBe(429);
    // A proxy that overwrites the header is now the source of truth, so a
    // genuinely different client IS a different bucket.
    expect((await guest(app, "9.9.9.9")).status).not.toBe(429);
  });
});
