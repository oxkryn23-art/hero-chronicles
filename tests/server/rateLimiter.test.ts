/**
 * The pre-session rate limiter and its client key.
 *
 * WHY THIS FILE EXISTS. Both used to be module-private inside
 * `src/server/index.ts`, with no test seam at all — which is how the header
 * that keys them stayed client-controlled long enough to be measured at
 * 30,530 guest accounts/minute from one machine, and how `hits` grew forever.
 * They were extracted so both facts could be pinned here.
 *
 * TRUSTED_PROXY is read once at module load, so the two branches need
 * `vi.resetModules()` + a fresh dynamic import (the `env-gates.test.ts` shape).
 */
import { describe, it, expect, afterEach, vi } from "vitest";

type Ctx = { req: { header(name: string): string | undefined } };
const ctxWithHeader = (xff?: string): Ctx => ({
  req: { header: (n: string) => (n === "x-forwarded-for" ? xff : undefined) },
});

afterEach(() => {
  delete process.env.TRUSTED_PROXY;
  delete process.env.TRUSTED_PROXY_ADDRS;
  vi.doUnmock("@hono/node-server/conninfo");
  vi.useRealTimers();
});

async function load(trusted: boolean | string, remoteAddress?: string) {
  vi.resetModules();
  if (trusted === true) process.env.TRUSTED_PROXY = "1";
  else if (typeof trusted === "string") process.env.TRUSTED_PROXY = trusted;
  else delete process.env.TRUSTED_PROXY;
  vi.doMock("@hono/node-server/conninfo", () => ({
    getConnInfo: () => {
      if (remoteAddress === undefined) throw new TypeError("no socket");
      return { remote: { address: remoteAddress } };
    },
  }));
  return import("../../src/server/rateLimiter");
}

describe("RateLimiter", () => {
  it("allows up to max in a window, then rejects", async () => {
    const { RateLimiter } = await load(false);
    const rl = new RateLimiter(3, 60_000);
    expect([rl.allow("k"), rl.allow("k"), rl.allow("k")]).toEqual([true, true, true]);
    expect(rl.allow("k")).toBe(false);
    rl.stop();
  });

  it("keys are independent — one key's flood does not block another", async () => {
    const { RateLimiter } = await load(false);
    const rl = new RateLimiter(1, 60_000);
    expect(rl.allow("a")).toBe(true);
    expect(rl.allow("a")).toBe(false);
    expect(rl.allow("b")).toBe(true);
    rl.stop();
  });

  it("the window really expires — a key allowed again once its window passes", async () => {
    vi.useFakeTimers();
    const { RateLimiter } = await load(false);
    const rl = new RateLimiter(1, 1_000);
    expect(rl.allow("k")).toBe(true);
    expect(rl.allow("k")).toBe(false);
    vi.advanceTimersByTime(1_001);
    expect(rl.allow("k")).toBe(true);
    rl.stop();
  });

  it("hits does NOT grow unbounded — expired keys are swept", async () => {
    // The actual regression: without the sweep, every key ever seen stays
    // resident in the very map meant to bound a flood.
    vi.useFakeTimers();
    const { RateLimiter } = await load(false);
    const rl = new RateLimiter(1000, 1_000);
    for (let i = 0; i < 500; i++) rl.allow(`spoofed-${i}`);
    expect(rl.size()).toBe(500);
    vi.advanceTimersByTime(1_500); // past the window AND the sweep interval
    expect(rl.size()).toBe(0);
    rl.stop();
  });

  it("the sweep keeps live keys — it prunes by expiry, not wholesale", async () => {
    vi.useFakeTimers();
    const { RateLimiter } = await load(false);
    const rl = new RateLimiter(10, 1_000, 400);
    rl.allow("old");
    vi.advanceTimersByTime(800);
    rl.allow("fresh"); // its own window ends at 1800
    vi.advanceTimersByTime(400); // now 1200: "old" expired, "fresh" has not
    expect(rl.size()).toBe(1);
    expect(rl.allow("fresh")).toBe(true);
    rl.stop();
  });
});

describe("clientKey", () => {
  it("WITHOUT TRUSTED_PROXY: ignores x-forwarded-for and uses the real socket", async () => {
    const { clientKey } = await load(false, "10.0.0.7");
    const key = clientKey(ctxWithHeader("1.2.3.4") as never);
    expect(key).toBe("10.0.0.7");
    expect(key).not.toBe("1.2.3.4");
  });

  it("WITHOUT TRUSTED_PROXY: two different spoofed headers share ONE bucket", async () => {
    // This is the anti-Sybil property, stated directly: a client rotating the
    // header can no longer mint a fresh bucket per request.
    const { clientKey } = await load(false, "10.0.0.7");
    expect(clientKey(ctxWithHeader("1.1.1.1") as never)).toBe(
      clientKey(ctxWithHeader("2.2.2.2") as never),
    );
  });

  // nginx ($proxy_add_x_forwarded_for), Cloudflare and most
  // load balancers APPEND the address they saw to whatever x-forwarded-for the
  // client sent. The FIRST entry is therefore the client's own claim; the
  // entry the trusted proxy wrote is at the RIGHT. Reading the first one let a
  // client behind such a proxy pick its own bucket again.
  it("WITH TRUSTED_PROXY=1: uses the address the proxy appended, not the client's claim", async () => {
    const { clientKey } = await load(true, "127.0.0.1");
    expect(clientKey(ctxWithHeader("1.2.3.4, 9.9.9.9") as never)).toBe("9.9.9.9");
    expect(clientKey(ctxWithHeader("9.9.9.9") as never)).toBe("9.9.9.9");
  });

  it("WITH TRUSTED_PROXY=1: a client rotating a spoofed first entry stays in ONE bucket", async () => {
    const { clientKey } = await load(true, "127.0.0.1");
    expect(clientKey(ctxWithHeader("1.1.1.1, 9.9.9.9") as never)).toBe(
      clientKey(ctxWithHeader("2.2.2.2, 9.9.9.9") as never),
    );
  });

  it("WITH TRUSTED_PROXY=2 (e.g. Cloudflare then nginx): counts two hops from the right", async () => {
    const { clientKey } = await load("2", "127.0.0.1");
    expect(clientKey(ctxWithHeader("spoofed, 5.5.5.5, 7.7.7.7") as never)).toBe("5.5.5.5");
  });

  it("TRUSTED_PROXY that is not a hop count is off, with the real socket", async () => {
    const { clientKey, TRUSTED_PROXY_HOPS } = await load("false", "10.0.0.7");
    expect(TRUSTED_PROXY_HOPS).toBe(0);
    expect(clientKey(ctxWithHeader("1.2.3.4") as never)).toBe("10.0.0.7");
  });

  it("WITH TRUSTED_PROXY but no header: falls back rather than throwing", async () => {
    const { clientKey } = await load(true, "127.0.0.1");
    expect(clientKey(ctxWithHeader(undefined) as never)).toBe("anon");
  });

  // Anti-abuse 2026-10-18: the header counts only when it arrives FROM the
  // proxy. A server listening beyond loopback by mistake must not let a client
  // that reached it directly, past the proxy, pick its own address.
  it("WITH TRUSTED_PROXY=1 but a connection that is not the proxy: the header is ignored", async () => {
    const { clientKey } = await load(true, "10.0.0.7");
    expect(clientKey(ctxWithHeader("9.9.9.9") as never)).toBe("10.0.0.7");
    expect(clientKey(ctxWithHeader("1.1.1.1, 9.9.9.9") as never)).toBe("10.0.0.7");
  });

  it("the proxy on loopback in any spelling is trusted", async () => {
    for (const peer of ["127.0.0.1", "127.0.0.53", "::1", "::ffff:127.0.0.1"]) {
      const { clientKey } = await load(true, peer);
      expect(clientKey(ctxWithHeader("9.9.9.9") as never), peer).toBe("9.9.9.9");
    }
  });

  it("a proxy on another machine is trusted only when TRUSTED_PROXY_ADDRS names it", async () => {
    process.env.TRUSTED_PROXY_ADDRS = "10.0.0.7, 10.0.0.8";
    const named = await load(true, "10.0.0.8");
    expect(named.clientKey(ctxWithHeader("9.9.9.9") as never)).toBe("9.9.9.9");
    process.env.TRUSTED_PROXY_ADDRS = "10.0.0.7";
    const other = await load(true, "10.0.0.9");
    expect(other.clientKey(ctxWithHeader("9.9.9.9") as never)).toBe("10.0.0.9");
  });

  it("survives a context with no real socket (app.request() in tests)", async () => {
    // Load-bearing: getConnInfo THROWS under Hono's own test harness, which
    // env-gates.test.ts and money-flush.test.ts both use against the real app.
    const { clientKey } = await load(false, undefined);
    expect(() => clientKey(ctxWithHeader("1.2.3.4") as never)).not.toThrow();
    expect(clientKey(ctxWithHeader("1.2.3.4") as never)).toBe("anon");
  });
});
