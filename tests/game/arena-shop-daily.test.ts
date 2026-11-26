/**
 * The Arena Shop's energy is once a server day: 30 points bought 60 energy with no limit, so one ranked win (20
 * points) was worth ~9 PvE runs and the Arena was the cheap way past the
 * energy gate. The limit is the config's (`perDay`), counted on the SERVER's
 * clock, and refused before any point is taken.
 */
import { describe, expect, it } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import { DEFAULT_CONFIG, createAccount, referenceTeam } from "../../src/game/config";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { GameService } from "../../src/game/service";
import type { GameConfig } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_000_000;
const DAY = 86_400_000;
const ENERGY = DEFAULT_CONFIG.pvp.arenaShop.find((i) => i.item === "energy")!;

function setup(config: GameConfig = DEFAULT_CONFIG) {
  let t = NOW;
  const accounts = new InMemoryAccountRepository();
  const a = createAccount("p1", NOW, config, referenceTeam());
  a.arenaPoints = 1_000;
  accounts.save(a);
  const service = new GameService({ notify: new NotificationStore(50),
    accounts,
    idempotency: new InMemoryIdempotencyStore<unknown>(),
    clock: { now: () => t },
    config,
    officialScenes: NO_SCENES,
  });
  let n = 0;
  const buy = (item: string) => service.buyArenaItem("p1", item, `buy-request-${String(++n).padStart(4, "0")}`);
  return { accounts, buy, advance: (ms: number) => (t += ms) };
}

describe("the Arena Shop's energy: once a server day", () => {
  it("the numbers: 40 points for 20 energy, once a day", () => {
    expect(ENERGY).toMatchObject({ cost: 40, energy: 20, perDay: 1 });
  });

  it("the second buy the same day is refused and costs nothing; the next server day sells again", () => {
    const s = setup();
    expect(s.buy("energy").granted.energy).toBe(ENERGY.energy);
    const points = s.accounts.get("p1")!.arenaPoints;
    expect(() => s.buy("energy")).toThrowError(expect.objectContaining({ code: "ARENA_DAILY_LIMIT" }));
    expect(s.accounts.get("p1")!.arenaPoints, "nothing taken for a refused buy").toBe(points);
    // Late the same server day: still refused.
    s.advance(DAY - 1 - NOW); // NOW is inside day 0: this is its last millisecond
    expect(() => s.buy("energy")).toThrowError(expect.objectContaining({ code: "ARENA_DAILY_LIMIT" }));
    s.advance(2);
    expect(s.buy("energy").granted.energy).toBe(ENERGY.energy);
  });

  it("the scroll has no daily limit", () => {
    const s = setup();
    s.buy("scroll");
    s.buy("scroll");
    expect(s.accounts.get("p1")!.arenaPoints).toBe(1_000 - 2 * DEFAULT_CONFIG.pvp.arenaShop.find((i) => i.item === "scroll")!.cost);
  });

  it("the limit is the config's own number (prove origin: 3 a day sells three)", () => {
    const three: GameConfig = {
      ...DEFAULT_CONFIG,
      pvp: { ...DEFAULT_CONFIG.pvp, arenaShop: DEFAULT_CONFIG.pvp.arenaShop.map((i) => (i.item === "energy" ? { ...i, perDay: 3 } : i)) },
    };
    const s = setup(three);
    for (let i = 0; i < 3; i++) s.buy("energy");
    expect(() => s.buy("energy")).toThrowError(expect.objectContaining({ code: "ARENA_DAILY_LIMIT" }));
  });
});
