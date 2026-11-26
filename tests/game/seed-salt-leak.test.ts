/**
 * The server's seed salt never reaches a player.
 *
 * Every seed used to be the salt followed by readable parts
 * (`${seedSalt}:${accountId}:summon:${nonce}`), and seeds go out in responses:
 * the summon result, a run's `seeds` and every battle log's `battle-start`
 * event (manual battles, runs, replays, PvP). One summon was enough to read the
 * salt off the response and precompute every later summon, drop and gear roll.
 */
import { describe, expect, it } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { NO_SCENES } from "./scenes.fixture";

const SALT = "the-real-server-salt-4f1c9a";
const NOW = 1_000_000;
const STARTER = ["h-dagerna", "h-lena", "h-flena"];

function service() {
  const accounts = new InMemoryAccountRepository();
  const account = createAccount("p1", NOW, undefined, referenceTeam());
  account.inventory.scrolls = 5;
  accounts.save(account);
  const config = { ...DEFAULT_CONFIG, seedSalt: SALT };
  return new GameService({ notify: new NotificationStore(50), accounts, idempotency: new InMemoryIdempotencyStore<unknown>(), clock: fixedClock(NOW), config, officialScenes: NO_SCENES });
}

describe("responses carry no trace of the seed salt", () => {
  it("a summon result", () => {
    const res = service().summon({ accountId: "p1", free: false, summonId: "s1" });
    expect(JSON.stringify(res)).not.toContain(SALT);
  });

  it("a finished run: its seeds and its battle log", () => {
    const res = service().runDungeon({ accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, runId: "r1" });
    expect(JSON.stringify(res)).not.toContain(SALT);
  });

  it("a manual battle's opening state", () => {
    const res = service().startManualBattle({ accountId: "p1", dungeonId: "nelychbo-1", teamHeroInstanceIds: STARTER, battleId: "b1" });
    expect(JSON.stringify(res)).not.toContain(SALT);
  });
});
