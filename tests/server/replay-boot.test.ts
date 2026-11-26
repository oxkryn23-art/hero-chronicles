/**
 * Replays left the snapshot (src/game/replay.ts): the real server module,
 * booted on a data dir from before, moves the old `state-stores/replays.json`
 * into one file per account, and its flush never writes replays again.
 *
 * DATA_DIR is set BEFORE the import, so this file gets the boot of its own
 * (Vitest isolates each file's module registry; reset.test.ts does the same).
 */
import { afterAll, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ReplayRecord } from "../../src/game/replay";

const dataDir = mkdtempSync(join(tmpdir(), "hc-replay-boot-"));
const storeDir = join(dataDir, "state-stores");
mkdirSync(storeDir);
const at = Date.now() - 60_000;
const legacy: [string, ReplayRecord[]][] = [
  ["guest:boot-1", [{
    id: "boot-r1", accountId: "guest:boot-1", kind: "arena", opponent: "Only The Old File Knows",
    outcome: "win", turns: 9, createdAt: at, battle: { seed: "s", log: [] } as never,
  }]],
];
writeFileSync(join(storeDir, "replays.json"), JSON.stringify(legacy));
writeFileSync(join(storeDir, "chat.json"), "[]"); // any other store: not a fresh boot
process.env.DATA_DIR = dataDir;

const world = await import("../../src/server/world");

afterAll(() => rmSync(dataDir, { recursive: true, force: true }));

describe("replays at boot", () => {
  it("the old store file is moved into per-account files and renamed", () => {
    expect(world.replays.get("guest:boot-1", "boot-r1")?.opponent).toBe("Only The Old File Knows");
    expect(readdirSync(join(dataDir, "replays"))).toEqual(["guest_3aboot-1.json"]);
    expect(existsSync(join(storeDir, "replays.json"))).toBe(false);
    expect(readdirSync(storeDir).some((n) => n.startsWith("replays.json.migrated-"))).toBe(true);
  });

  it("is not a snapshot store: a flush after a new replay writes no replays.json", () => {
    expect(Object.keys(world.SNAPSHOT_STORES)).not.toContain("replays");
    world.replays.record({ ...legacy[0]![1][0]!, id: "boot-r2", createdAt: Date.now() });
    world.flushNow();
    expect(existsSync(join(storeDir, "replays.json"))).toBe(false);
    expect(world.replays.list("guest:boot-1").map((r) => r.id)).toEqual(["boot-r2", "boot-r1"]);
  });
});
