/**
 * Guild tags are unique, case-insensitively, and the
 * duplicates from before are only listed - never renamed or deleted.
 */
import { describe, expect, it } from "vitest";
import { NO_PRESENCE } from "../../src/game/presence";

import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { duplicateGuildTags, GuildService } from "../../src/game/guild";
import { InMemoryAccountRepository, InMemoryGuildStore } from "../../src/game/repository";
import type { Guild } from "../../src/game/types";

const NOW = 1_000_000;

function setup() {
  const accounts = new InMemoryAccountRepository();
  const guilds = new InMemoryGuildStore();
  const svc = new GuildService({ presence: NO_PRESENCE, linked: () => false, accounts, guilds, clock: fixedClock(NOW), config: DEFAULT_CONFIG });
  for (const id of ["a", "b"]) {
    const acc = createAccount(id, NOW, DEFAULT_CONFIG, referenceTeam(), `Player${id}`);
    acc.runCounter = 1;
    acc.gold = 10_000;
    accounts.save(acc);
  }
  return { accounts, guilds, svc };
}

describe("guild tags", () => {
  it("a tag already held - in any case - is refused, and the founder keeps their gold", () => {
    const { accounts, svc } = setup();
    svc.create({ accountId: "a", name: "First", tag: "Iron" });
    for (const tag of ["IRON", "iron", " iRoN "]) {
      expect(() => svc.create({ accountId: "b", name: "Second", tag })).toThrowError(
        expect.objectContaining({ code: "GUILD_TAG_TAKEN" }),
      );
    }
    expect(accounts.get("b")!.gold).toBe(10_000);
    expect(accounts.get("b")!.guildId).toBeUndefined();
    expect(svc.create({ accountId: "b", name: "Second", tag: "SOLX" }).tag).toBe("SOLX");
  });

  it("an older lower-case tag in the store still counts", () => {
    const { guilds, svc } = setup();
    guilds.save({ id: "g-old", name: "Old", tag: "dawn", leaderId: "x", memberIds: ["x"], createdAt: 0, elo: 0, lastWarAt: 0 } as Guild);
    expect(() => svc.create({ accountId: "a", name: "New", tag: "DAWN" })).toThrowError(
      expect.objectContaining({ code: "GUILD_TAG_TAKEN" }),
    );
  });

  it("duplicateGuildTags lists existing duplicates case-insensitively and changes nothing", () => {
    const list = [
      { id: "1", name: "One", tag: "AAA" },
      { id: "2", name: "Two", tag: "aaa" },
      { id: "3", name: "Three", tag: "BBB" },
    ];
    const before = JSON.stringify(list);
    expect(duplicateGuildTags(list)).toEqual([
      { tag: "AAA", guilds: [{ id: "1", name: "One", tag: "AAA" }, { id: "2", name: "Two", tag: "aaa" }] },
    ]);
    expect(JSON.stringify(list)).toBe(before);
  });
});
