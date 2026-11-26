import type { Context } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";

/**
 * Trust `x-forwarded-for`? OFF by default. TRUSTED_PROXY is the NUMBER of
 * proxies in front of this process that each append to the header - 1 for
 * nginx or a load balancer, 2 for Cloudflare in front of nginx. Set it without
 * one and the client picks its own bucket.
 *
 * The default used to be the opposite, implicitly: `clientKey` read the header
 * unconditionally, so the anti-Sybil cap on /api/auth/guest was defeated by
 * rotating one header value. Measured live before the fix: 30,530 guest
 * accounts/minute from one machine, zero rate-limit hits.
 *
 * WHY A HOP COUNT. This used to be a presence flag and
 * `clientKey` took the FIRST entry. But nginx ($proxy_add_x_forwarded_for),
 * Cloudflare and most load balancers APPEND the address they saw: the first
 * entry is whatever the client sent, and only the last N were written by the
 * N proxies we trust. Reading from the left gave the client its own bucket
 * back behind exactly the proxies this setting exists for.
 *
 * "1" keeps meaning what it meant before; "true" reads as 1. Anything that is
 * not a positive whole number is off. Read once at module load.
 */
function parseHops(raw: string | undefined): number {
  const value = raw?.trim().toLowerCase();
  if (!value) return 0;
  if (value === "true") return 1;
  return /^[1-9][0-9]*$/.test(value) ? Number(value) : 0;
}
export const TRUSTED_PROXY_HOPS = parseHops(process.env.TRUSTED_PROXY);
export const TRUSTED_PROXY = TRUSTED_PROXY_HOPS > 0;

/**
 * WHO may write x-forwarded-for (anti-abuse, 2026-10-18). TRUSTED_PROXY used to
 * trust the header from ANY connection: a server that listened beyond
 * 127.0.0.1 by mistake (HOST=0.0.0.0) let anyone reaching the port directly,
 * past the reverse proxy, pick their own address again. Now the header counts
 * only when the socket it arrived on is the proxy itself: loopback (a proxy on
 * the same machine), or one of TRUSTED_PROXY_ADDRS (comma-separated
 * exact addresses, for a proxy on another machine). From any other peer the
 * peer's own address is the key, header or not.
 */
export const TRUSTED_PROXY_ADDRS = new Set(
  (process.env.TRUSTED_PROXY_ADDRS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
);

export function isTrustedPeer(address: string): boolean {
  const a = address.trim().toLowerCase();
  if (TRUSTED_PROXY_ADDRS.has(a)) return true;
  return /^127\.\d+\.\d+\.\d+$/.test(a) || a === "::1" || /^::ffff:127\.\d+\.\d+\.\d+$/.test(a);
}

/**
 * Tiny fixed-window rate limiter (per key). In-memory.
 *
 * Expired entries are swept on a timer rather than lazily inside `allow()`:
 * `allow` runs on EVERY /api/* request (the hottest path in the app), and a
 * lazy sweep there would cost work proportional to exactly the thing this
 * bounds. The timer follows `backup.ts`/`audit.ts`'s own dedicated-timer
 * shape, not `InMemorySessionStore`'s lazy-prune-on-resolve (different call
 * pattern: a session is checked one at a time by design, `hits` is not).
 *
 * Without the sweep the map grew forever — every spoofed key ever seen stayed
 * resident in the very structure meant to stop the flood.
 */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    sweepMs: number = windowMs,
  ) {
    this.timer = setInterval(() => this.prune(Date.now()), sweepMs);
    // Never hold the process open for a rate limiter.
    this.timer.unref?.();
  }

  allow(key: string): boolean {
    const now = Date.now();
    const rec = this.hits.get(key);
    if (!rec || rec.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return true;
    }
    if (rec.count >= this.max) return false;
    rec.count += 1;
    return true;
  }

  /**
   * Whether `key` has used up its window, WITHOUT counting this as a hit. For
   * limits that count only some outcomes (a wrong redeem code): check first,
   * then `allow()` only when the outcome is one that counts.
   */
  isBlocked(key: string): boolean {
    const rec = this.hits.get(key);
    return !!rec && rec.resetAt > Date.now() && rec.count >= this.max;
  }

  private prune(now: number): void {
    for (const [key, rec] of this.hits) {
      if (rec.resetAt <= now) this.hits.delete(key);
    }
  }

  /** Test hook: how many keys are currently resident. */
  size(): number {
    return this.hits.size;
  }

  /** Stop the sweep timer (tests; the timer is unref'd otherwise). */
  stop(): void {
    clearInterval(this.timer);
  }
}

/**
 * Client identity for the pre-session ceiling.
 *
 * With TRUSTED_PROXY=N and the request arriving FROM the proxy (isTrustedPeer):
 * the entry N from the right of `x-forwarded-for` - the address the outermost
 * trusted proxy saw (see TRUSTED_PROXY_HOPS). Otherwise (the default, or a
 * connection that did not come through the proxy): the REAL socket address,
 * which a client cannot choose.
 *
 * With no socket at all (`app.request()`, tests only - a real Node server
 * always has one) the peer is unknown, and the header is read as before.
 *
 * The try/catch is load-bearing, not defensive habit. `getConnInfo(c)` reads the
 * Node socket off the request and THROWS ("Cannot read properties of undefined
 * (reading 'server')") when there is no real socket — which is exactly the case
 * under Hono's own `app.request()` test harness. `tests/server/env-gates.test.ts`
 * and `tests/server/money-flush.test.ts` both drive the real `app` that way (they
 * mock `serve`, but not this module), so without the fallback they'd start
 * throwing the moment this ships.
 */
export const clientKey = (c: Context): string => {
  let peer: string | null = null;
  try {
    peer = getConnInfo(c).remote.address ?? null;
  } catch {
    // No real socket (app.request() in tests) — the peer is unknown.
  }
  if (TRUSTED_PROXY && (peer === null || isTrustedPeer(peer))) {
    const hops = (c.req.header("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
    // Fewer entries than proxies: no client claim to skip, take the leftmost.
    return hops[Math.max(0, hops.length - TRUSTED_PROXY_HOPS)] || "anon";
  }
  return peer || "anon";
};
