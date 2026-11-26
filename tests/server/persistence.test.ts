/**
 * File-snapshot persistence: every in-memory store round-trips through
 * `serialize()` → JSON → `hydrate()`, and the `Persistence` layer survives a
 * full `mutate → flush → reload-into-fresh-stores` cycle over a temp file.
 *
 * This is the durability guarantee the game leans on until the Postgres swap:
 * a server restart must not wipe accounts / guilds / sessions / bans.
 */

import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  InMemoryAccountRepository,
  InMemoryGuildStore,
  InMemoryBanStore,
  InMemorySessionStore,
  InMemoryIdempotencyStore,
} from "../../src/game/repository";
import { Persistence } from "../../src/server/persistence";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";
import type { Guild } from "../../src/game/types";

const NOW = 1_700_000_000_000;

/** Simulate the file boundary: serialize → JSON → parse → hydrate into a fresh store. */
function roundTrip<T extends { serialize(): unknown; hydrate(d: unknown): void }>(
  source: T,
  fresh: T,
): T {
  fresh.hydrate(JSON.parse(JSON.stringify(source.serialize())));
  return fresh;
}

function makeGuild(id: string): Guild {
  return {
    id,
    name: `Guild ${id}`,
    tag: id.toUpperCase().slice(0, 4),
    leaderId: "acc-1",
    memberIds: ["acc-1", "acc-2"],
    createdAt: NOW,
    lastWarAt: 0,
    elo: DEFAULT_CONFIG.guild.startElo,
  };
}

describe("store serialize/hydrate round-trips", () => {
  it("accounts survive a JSON round-trip (including nested teams/inventory)", () => {
    const src = new InMemoryAccountRepository();
    const acc = createAccount("acc-1", NOW, DEFAULT_CONFIG, undefined, "Alice");
    acc.gold = 1234;
    acc.defenseTeam = ["h-knight", "h-cleric"];
    acc.guildDefenseTeam = ["h-cleric"];
    acc.arenaPoints = 48;
    src.save(acc);

    const restored = roundTrip(src, new InMemoryAccountRepository());
    const got = restored.get("acc-1");
    expect(got).toBeDefined();
    expect(got!.name).toBe("Alice");
    expect(got!.gold).toBe(1234);
    expect(got!.defenseTeam).toEqual(["h-knight", "h-cleric"]);
    expect(got!.guildDefenseTeam).toEqual(["h-cleric"]);
    expect(got!.arenaPoints).toBe(48);
    expect(got!.heroes.length).toBe(acc.heroes.length);
  });

  // Until the Arena and guild-war teams were split, `defenseTeam` WAS the
  // guild-war team, so a save from before the split keeps defending its guild
  // with it. The two lists differ before the save is aged, so the copy can
  // only have come from `defenseTeam`.
  it("an old save without a guild defense team takes a copy of its defense team", () => {
    const src = new InMemoryAccountRepository();
    const acc = createAccount("acc-old", NOW, DEFAULT_CONFIG, undefined, "Old");
    acc.defenseTeam = ["h-knight", "h-cleric"];
    acc.guildDefenseTeam = ["h-ranger"];
    src.save(acc);
    const data = JSON.parse(JSON.stringify(src.serialize()));
    const json = JSON.stringify(data);
    expect(json).toContain("h-ranger");
    const aged = JSON.parse(json.replace(/"guildDefenseTeam":\["h-ranger"\],?/, ""));
    expect(JSON.stringify(aged)).not.toContain("guildDefenseTeam");
    const restored = new InMemoryAccountRepository();
    restored.hydrate(aged);
    const got = restored.get("acc-old")!;
    expect(got.guildDefenseTeam).toEqual(["h-knight", "h-cleric"]);
    // a copy, not the same array: changing one team must not move the other
    got.guildDefenseTeam.pop();
    expect(got.defenseTeam).toEqual(["h-knight", "h-cleric"]);
  });

  it("guilds round-trip with members + elo", () => {
    const src = new InMemoryGuildStore();
    src.save(makeGuild("g1"));
    const restored = roundTrip(src, new InMemoryGuildStore());
    const g = restored.get("g1");
    expect(g).toBeDefined();
    expect(g!.memberIds).toEqual(["acc-1", "acc-2"]);
    expect(g!.elo).toBe(DEFAULT_CONFIG.guild.startElo);
    expect(restored.findByName("Guild g1")).toBeDefined();
  });

  it("bans round-trip", () => {
    const src = new InMemoryBanStore();
    src.banAccount("acc-9");
    const restored = roundTrip(src, new InMemoryBanStore());
    expect(restored.isAccountBanned("acc-9")).toBe(true);
    expect(restored.isAccountBanned("other")).toBe(false);
  });

  it("sessions + idempotency keys round-trip", () => {
    const sessions = new InMemorySessionStore();
    const token = sessions.create("acc-1");
    expect(roundTrip(sessions, new InMemorySessionStore()).resolve(token)).toBe("acc-1");

    const idem = new InMemoryIdempotencyStore<{ ok: boolean }>();
    idem.record("key-1", { ok: true });
    expect(roundTrip(idem, new InMemoryIdempotencyStore<{ ok: boolean }>()).get("key-1")).toEqual({
      ok: true,
    });
  });
});

describe("Persistence (file snapshot)", () => {
  const dir = mkdtempSync(join(tmpdir(), "host-persist-"));
  const file = join(dir, "state.json");
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("load → mutate → flush → reload survives a restart", () => {
    // First boot: fresh (no file yet).
    const accounts = new InMemoryAccountRepository();
    const guilds = new InMemoryGuildStore();
    const bans = new InMemoryBanStore();
    const p = new Persistence({ accounts, guilds, bans }, { file });
    expect(p.load()).toBe(false); // nothing to load on a fresh boot

    // Mutate, then snapshot to disk.
    const acc = createAccount("acc-1", NOW, DEFAULT_CONFIG, undefined, "Alice");
    acc.gold = 777;
    accounts.save(acc);
    guilds.save(makeGuild("g1"));
    bans.banAccount("BANNED-ACCOUNT");
    p.flush();

    // Second boot: brand-new stores (simulates a process restart).
    const accounts2 = new InMemoryAccountRepository();
    const guilds2 = new InMemoryGuildStore();
    const bans2 = new InMemoryBanStore();
    const p2 = new Persistence({ accounts: accounts2, guilds: guilds2, bans: bans2 }, { file });
    expect(p2.load()).toBe(true);

    expect(accounts2.get("acc-1")?.gold).toBe(777);
    expect(guilds2.get("g1")?.name).toBe("Guild g1");
    expect(bans2.isAccountBanned("BANNED-ACCOUNT")).toBe(true);
  });

  it("ignores stores absent from the snapshot (forward/backward compatible)", () => {
    const accounts = new InMemoryAccountRepository();
    accounts.save(createAccount("acc-1", NOW));
    new Persistence({ accounts }, { file: join(dir, "partial.json") }).flush();

    // A later boot adds a NEW store that wasn't in the old snapshot — load must not throw.
    const accounts2 = new InMemoryAccountRepository();
    const sessions2 = new InMemorySessionStore();
    const p = new Persistence(
      { accounts: accounts2, sessions: sessions2 },
      { file: join(dir, "partial.json") },
    );
    expect(p.load()).toBe(true);
    expect(accounts2.get("acc-1")).toBeDefined(); // known store hydrated
  });
});
