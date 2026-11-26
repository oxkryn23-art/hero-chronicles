/**
 * A manual battle costs energy at START and pays out at FINISH, and it lives in
 * memory — so a restart takes it with it and the energy is simply gone. At ten
 * minutes a point that is twenty to ninety minutes of regeneration for nothing,
 * and a deploy at a busy moment does it to everyone mid-battle at once.
 *
 * The claim ticket on the account is what lets the next boot give it back. What
 * these tests hold down is the three ways a refund goes wrong, because each of
 * them is worse than not refunding at all:
 *
 *   - paying twice, if a crash lands between crediting and clearing
 *   - paying for a battle that actually finished and took its loot
 *   - paying into a bar that regeneration already refilled, which is a top-up
 *     rather than compensation
 */
import { describe, it, expect } from "vitest";
import { NotificationStore } from "../../src/game/notify";
import {
  forgetOpenBattle,
  refundAbandonedBattles,
  rememberOpenBattle,
} from "../../src/game/open-battles";
import { GameService } from "../../src/game/service";
import { InMemoryAccountRepository, InMemoryIdempotencyStore } from "../../src/game/repository";
import { fixedClock } from "../../src/game/clock";
import { createAccount, DEFAULT_CONFIG, referenceTeam } from "../../src/game/config";
import type { Account } from "../../src/game/types";
import { NO_SCENES } from "./scenes.fixture";

const NOW = 1_700_000_000_000;
const CAP = DEFAULT_CONFIG.energy.cap;
const REGEN_MS = DEFAULT_CONFIG.energy.regenMs;
const STARTER = ["h-dagerna", "h-lena", "h-flena"];
const DUNGEON = Object.keys(DEFAULT_CONFIG.dungeons)[0]!;

function repo(prep?: (a: Account) => void) {
  const accounts = new InMemoryAccountRepository();
  const a = createAccount("p1", NOW, DEFAULT_CONFIG, referenceTeam());
  a.activeTeam = [...STARTER];
  prep?.(a);
  accounts.save(a);
  return accounts;
}

const energyOf = (accounts: InMemoryAccountRepository) => accounts.get("p1")!.energy;
const claimsOf = (accounts: InMemoryAccountRepository) => accounts.get("p1")!.openBattles ?? [];

describe("the energy for a lost battle comes back", () => {
  it("an unfinished battle is refunded at boot", () => {
    const accounts = repo((a) => {
      a.energy = 20;
      a.openBattles = [{ battleId: "b1", energySpent: 7 }];
    });

    const out = refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG);
    expect(out).toEqual({ accounts: 1, battles: 1, energy: 7 });
    expect(energyOf(accounts)).toBe(27);
    expect(claimsOf(accounts), "and the claim is spent").toEqual([]);
  });

  it("several claims on one account are all paid", () => {
    const accounts = repo((a) => {
      a.energy = 10;
      a.openBattles = [
        { battleId: "b1", energySpent: 2 },
        { battleId: "b2", energySpent: 5 },
        { battleId: "b3", energySpent: 9 },
      ];
    });
    expect(refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG).energy).toBe(16);
    expect(energyOf(accounts)).toBe(26);
  });

  it("an account with no claims is left alone entirely", () => {
    const accounts = repo((a) => {
      a.energy = 33;
    });
    const out = refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG);
    expect(out).toEqual({ accounts: 0, battles: 0, energy: 0 });
    expect(energyOf(accounts)).toBe(33);
  });
});

describe("it never pays twice", () => {
  it("a second boot finds nothing to refund", () => {
    // The realistic shape of a double-pay: the server comes back up twice in a
    // row, either because the deploy was rolled back or because it crashed on
    // the way in.
    const accounts = repo((a) => {
      a.energy = 10;
      a.openBattles = [{ battleId: "b1", energySpent: 8 }];
    });

    expect(refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG).energy).toBe(8);
    expect(energyOf(accounts)).toBe(18);

    const second = refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG);
    expect(second).toEqual({ accounts: 0, battles: 0, energy: 0 });
    expect(energyOf(accounts), "still 18, not 26").toBe(18);
  });

  it("crediting and clearing are ONE account write, so a crash cannot split them", () => {
    // The property that makes the test above hold under a crash rather than
    // only under a clean second call: whatever the next boot reads, it reads
    // both halves or neither. Asserted on what is actually stored.
    const accounts = repo((a) => {
      a.energy = 10;
      a.openBattles = [{ battleId: "b1", energySpent: 8 }];
    });
    const writes: Array<{ energy: number; claims: number }> = [];
    const save = accounts.save.bind(accounts);
    accounts.save = (acc: Account) => {
      writes.push({ energy: acc.energy, claims: (acc.openBattles ?? []).length });
      save(acc);
    };

    refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG);
    expect(writes, "one write, carrying the credit and the cleared list together").toEqual([
      { energy: 18, claims: 0 },
    ]);
  });
});

describe("it never pays for a battle that finished", () => {
  it("the settlement drops the claim, so nothing is owed for it", () => {
    const accounts = repo((a) => {
      a.energy = CAP;
      a.dungeonWins[DUNGEON] = 99;
    });
    const game = new GameService({ notify: new NotificationStore(50),
      accounts,
      idempotency: new InMemoryIdempotencyStore<unknown>(),
      clock: fixedClock(NOW),
      config: DEFAULT_CONFIG,
      officialScenes: NO_SCENES,
    });

    const started = game.startManualBattle({
      accountId: "p1",
      dungeonId: DUNGEON,
      teamHeroInstanceIds: STARTER,
      battleId: "b1",
    });
    expect(claimsOf(accounts), "the start leaves a claim").toEqual([
      { battleId: "b1", energySpent: started.energySpent },
    ]);
    const afterStart = energyOf(accounts);

    game.settleManualBattle({
      accountId: "p1",
      dungeonId: DUNGEON,
      outcome: "win",
      teamHeroInstanceIds: started.participantIds,
      lootSeed: started.lootSeed,
      energySpent: started.energySpent,
      battleId: "b1",
    });
    expect(claimsOf(accounts), "the settlement spends it").toEqual([]);

    const out = refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG);
    expect(out.battles).toBe(0);
    expect(energyOf(accounts), "a battle that paid out is not also refunded").toBe(afterStart);
  });

  it("one finished and one abandoned: only the abandoned one is paid", () => {
    const accounts = repo((a) => {
      a.energy = 20;
      a.openBattles = [
        { battleId: "finished", energySpent: 4 },
        { battleId: "abandoned", energySpent: 6 },
      ];
    });
    const acc = accounts.get("p1")!;
    forgetOpenBattle(acc, "finished");
    accounts.save(acc);

    expect(refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG).energy).toBe(6);
    expect(energyOf(accounts)).toBe(26);
  });
});

describe("it never pays into a bar that is already full", () => {
  it("never takes energy away: an account above the cap keeps what it has", () => {
    // Quest rewards, refills and the tutorial bonus may push energy past the
    // cap on purpose. A refund that clamps to the cap must not clamp DOWN -
    // with the cap at 40 (2026-10-11) a quest bonus puts accounts there daily.
    const accounts = repo((a) => {
      a.energy = CAP + 30;
      a.energyUpdatedAt = NOW;
      a.openBattles = [{ battleId: "b1", energySpent: 4 }];
    });
    const out = refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG);
    expect(energyOf(accounts)).toBe(CAP + 30);
    expect(out.energy).toBe(0);
  });

  it("the exact case: full, spent 5, regenerated it back", () => {
    // Sat at the cap, started a battle, the server died. By the time it comes
    // back the bar has filled the 5 in again — they have already been made
    // whole, and paying again would be a gain rather than compensation.
    const accounts = repo((a) => {
      a.energy = CAP - 5;
      a.energyUpdatedAt = NOW;
      a.openBattles = [{ battleId: "b1", energySpent: 5 }];
    });

    const later = NOW + 5 * REGEN_MS; // exactly enough to regenerate the 5
    const out = refundAbandonedBattles(accounts, later, DEFAULT_CONFIG);
    expect(energyOf(accounts), "clamped at the cap, not CAP + 5").toBe(CAP);
    expect(out.energy, "and it reports what it actually gave, which is nothing").toBe(0);
  });

  it("regen is reconciled BEFORE the refund is sized", () => {
    // If the refund were added to a stale figure and then clamped, a player who
    // had partly regenerated would be handed the difference twice.
    const accounts = repo((a) => {
      a.energy = CAP - 10;
      a.energyUpdatedAt = NOW;
      a.openBattles = [{ battleId: "b1", energySpent: 10 }];
    });
    const later = NOW + 4 * REGEN_MS; // 4 back on its own, 6 still owed
    const out = refundAbandonedBattles(accounts, later, DEFAULT_CONFIG);
    expect(energyOf(accounts)).toBe(CAP);
    expect(out.energy, "only the 6 that regen had not already covered").toBe(6);
  });

  it("a partly-empty bar takes the whole refund", () => {
    const accounts = repo((a) => {
      a.energy = 10;
      a.energyUpdatedAt = NOW;
      a.openBattles = [{ battleId: "b1", energySpent: 9 }];
    });
    expect(refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG).energy).toBe(9);
    expect(energyOf(accounts)).toBe(19);
  });
});

describe("the claim list is bounded", () => {
  it("past the cap the OLDEST claim goes, and the start still succeeds", () => {
    // The cap bounds the account ROW against a scripted client, not honest
    // play. Refusing the start would invent a failure real players would hit;
    // dropping the oldest costs a refund on the battle most likely abandoned.
    const account = createAccount("p1", NOW, DEFAULT_CONFIG, referenceTeam());
    const cap = DEFAULT_CONFIG.account.maxOpenBattles;
    for (let i = 0; i < cap + 5; i++) {
      rememberOpenBattle(account, `b${i}`, 2, DEFAULT_CONFIG);
    }
    expect(account.openBattles).toHaveLength(cap);
    expect(account.openBattles![0]!.battleId).toBe("b5");
    expect(account.openBattles![cap - 1]!.battleId).toBe(`b${cap + 4}`);
  });

  it("a free start leaves no claim, because there is nothing to give back", () => {
    const account = createAccount("p1", NOW, DEFAULT_CONFIG, referenceTeam());
    rememberOpenBattle(account, "b1", 0, DEFAULT_CONFIG);
    expect(account.openBattles).toEqual([]);
  });
});

describe("an account saved before this field existed", () => {
  it("reads as nothing owed, rather than as a crash", () => {
    const accounts = new InMemoryAccountRepository();
    const legacy = createAccount("p1", NOW, DEFAULT_CONFIG, referenceTeam()) as Account & { openBattles?: unknown };
    delete legacy.openBattles;
    accounts.save(legacy);
    expect(() => refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG)).not.toThrow();
    expect(refundAbandonedBattles(accounts, NOW, DEFAULT_CONFIG).battles).toBe(0);
  });
});
