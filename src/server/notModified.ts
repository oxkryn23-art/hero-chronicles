/**
 * A static file the browser already holds is answered `304 Not Modified`.
 *
 * serveStatic (@hono/node-server) stamps every file with `Last-Modified` but
 * never reads `If-Modified-Since`: once a file's ten minutes are over
 * (index.ts STATIC_MAX_AGE_S), the browser asks again and got the whole file
 * back every time - a returning player's reload after a break moved 12.5 MB
 * (the village, the HUD, the heroes' pictures; measured 2026-11-02,
 * tools/tutorial_walk --perf), the same as a first visit. Answered 304, the
 * reload moves headers only, and the file's own Cache-Control comes with the
 * 304, so the browser keeps it ten more minutes.
 *
 * It judges the response serveStatic built, not the path: whatever answered
 * with a `Last-Modified` is a file, and a file whose time is not later than
 * the browser's copy has not changed. A rebuilt or replaced file has a newer
 * time and goes out in full. The opened file is closed unread.
 */
import type { MiddlewareHandler } from "hono";

export const notModified: MiddlewareHandler = async (c, next) => {
  await next();
  if (c.req.method !== "GET" && c.req.method !== "HEAD") return;
  if (c.res.status !== 200) return;
  const since = Date.parse(c.req.header("If-Modified-Since") ?? "");
  const modified = Date.parse(c.res.headers.get("Last-Modified") ?? "");
  if (!Number.isFinite(since) || !Number.isFinite(modified) || modified > since) return;
  await c.res.body?.cancel().catch(() => {});
  // Hono carries the old response's headers over to the new one: the body's own go after
  c.res = new Response(null, { status: 304 });
  for (const h of ["Content-Length", "Content-Type", "Content-Encoding", "Content-Range", "Accept-Ranges"]) c.res.headers.delete(h);
};
