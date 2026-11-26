/**
 * Guild ranks after a code-only rollback to alpha.3 and back.
 *
 * alpha.3 has no ranks. Rolled back onto an alpha.4 data dir, it keeps the
 * guild's `roles` in the file (it saves the guild object it loaded) but does
 * not take a rank away when its holder leaves - checked 2026-10-18 by booting
 * v0.1.0-alpha.3 on data alpha.4 wrote and letting a deputy leave. Loading that
 * file again, a rank of someone who is no longer a member is dropped, so they
 * come back as a plain member if they ever rejoin.
 */
import { describe, expect, it } from "vitest";
import { InMemoryGuildStore } from "../../src/game/repository";
import { roleOf } from "../../src/game/guildRoles";
import type { Guild } from "../../src/game/types";

/** What alpha.3 wrote after the deputy `gone` left: still in `roles`, out of `memberIds`. */
const AFTER_ROLLBACK: Guild = {
  id: "guild-1",
  name: "Iron Covenant",
  tag: "IRC",
  leaderId: "lead",
  memberIds: ["lead", "officer"],
  createdAt: 1,
  elo: 200,
  lastWarAt: 0,
  roles: { officer: "officer", gone: "deputy" },
} as Guild;

describe("a guild's ranks loaded after a rollback", () => {
  it("drops the rank of someone who is no longer a member, and keeps the members' ranks", () => {
    const store = new InMemoryGuildStore();
    store.hydrate(JSON.parse(JSON.stringify([AFTER_ROLLBACK])));
    const g = store.get("guild-1")!;
    expect(g.roles).toEqual({ officer: "officer" });
    expect(roleOf(g, "officer")).toBe("officer");
    expect(roleOf(g, "lead")).toBe("leader");
    // the day `gone` rejoins, they are a member, not a deputy
    const rejoined: Guild = { ...g, memberIds: [...g.memberIds, "gone"] };
    expect(roleOf(rejoined, "gone")).toBe("member");
  });

  it("leaves a guild without stale ranks exactly as it was saved", () => {
    const clean = { ...AFTER_ROLLBACK, memberIds: ["lead", "officer", "gone"] };
    const store = new InMemoryGuildStore();
    store.hydrate(JSON.parse(JSON.stringify([clean])));
    expect(store.serialize()).toEqual([clean]);
  });
});
