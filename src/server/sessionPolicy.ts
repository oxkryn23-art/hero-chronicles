/**
 * Which requests need a player session, and which do not.
 *
 * Closed by default: every `/api` route needs an `x-session` unless it is
 * named here. The server used to fall back to the shared `demo` account for a
 * request with no session unless REQUIRE_SESSION was set - so a production
 * server started without that flag let anyone spend demo's gold. That
 * fallback now exists only for a
 * DEV_TOOLS server (see index.ts).
 *
 *  - "public":   no account involved - health, sign-in, and the two things a
 *                signed-out visitor loads: the landing page's player counts
 *                and profile photos (an <img> cannot send a header).
 *  - "own-auth": routers that authenticate on their own - admin (secret).
 *  - "session":  everything else.
 */
export type SessionPolicy = "public" | "own-auth" | "session";

export function sessionPolicy(method: string, path: string): SessionPolicy {
  if (path === "/api/health" || path.startsWith("/api/auth/")) return "public";
  if (method === "GET" && (path === "/api/stats" || path.startsWith("/api/avatars/"))) return "public";
  if (path === "/api/admin" || path.startsWith("/api/admin/")) return "own-auth";
  return "session";
}
