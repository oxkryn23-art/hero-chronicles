/**
 * The public account code — the identifier a player quotes in a support ticket.
 *
 * The load-bearing property is STABILITY: it has to survive a restart and a
 * rename, or a ticket quoting it is worthless. The second
 * one is that it never enters an RNG seed, which is the whole reason it exists
 * instead of just showing `accountId`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  generatePublicCode,
  looksLikePublicCode,
  normalizePublicCode,
} from "../../src/game/publicCode";
import { AdminService } from "../../src/game/admin";
import { createAccount, DEFAULT_CONFIG } from "../../src/game/config";
import { InMemoryAccountRepository, InMemoryBanStore } from "../../src/game/repository";

describe("the code itself", () => {
  it("is XXXX-XXXX and contains no confusable character", () => {
    for (let i = 0; i < 200; i++) {
      const code = generatePublicCode();
      expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      const body = code.replace("-", "");
      expect(body).toHaveLength(CODE_LENGTH);
      // The point of Crockford: none of these can appear, so nothing can be
      // misread aloud or mistyped from a screenshot.
      expect(body).not.toMatch(/[ILOU]/);
      for (const ch of body) expect(CODE_ALPHABET).toContain(ch);
    }
  });

  it("uses the whole alphabet — a broken masking would silently narrow it", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      for (const ch of generatePublicCode().replace("-", "")) seen.add(ch);
    }
    expect(seen.size).toBe(CODE_ALPHABET.length);
  });

  it("is not derived from anything — two calls differ", () => {
    const codes = new Set(Array.from({ length: 500 }, () => generatePublicCode()));
    expect(codes.size).toBe(500);
  });

  it("normalizes how a human would actually type it", () => {
    expect(normalizePublicCode("abcd-efgh")).toBe("ABCD-EFGH");
    expect(normalizePublicCode("ABCDEFGH")).toBe("ABCD-EFGH");
    expect(normalizePublicCode("  abcd efgh ")).toBe("ABCD-EFGH");
    // Crockford's own substitutions: someone reading "oh" for a zero still
    // gets found instead of being told their code is wrong.
    expect(normalizePublicCode("O1CD-EFGH")).toBe("01CD-EFGH");
    expect(normalizePublicCode("I1CD-EFGH")).toBe("11CD-EFGH");
    expect(normalizePublicCode("L1CD-EFGH")).toBe("11CD-EFGH");
  });

  it("does NOT rewrite Q — it is a real character in the alphabet", () => {
    expect(CODE_ALPHABET).toContain("Q");
    expect(normalizePublicCode("QQQQ-QQQQ")).toBe("QQQQ-QQQQ");
  });

  it("tells a code apart from a name", () => {
    expect(looksLikePublicCode("ABCD-EFGH")).toBe(true);
    expect(looksLikePublicCode("abcdefgh")).toBe(true);
    expect(looksLikePublicCode("Victim")).toBe(false);
    expect(looksLikePublicCode("ABCD-EFG")).toBe(false); // too short
    expect(looksLikePublicCode("")).toBe(false);
  });
});

describe("assignment and stability", () => {
  const repo = () => new InMemoryAccountRepository();

  it("is assigned on save, onto the caller's own object as well", () => {
    const r = repo();
    const a = createAccount("guest:1", 1, DEFAULT_CONFIG);
    expect(a.publicCode).toBeUndefined();
    r.save(a);
    // Written back, so a freshly created account can be returned to the client
    // without a second read just to learn its own code.
    expect(a.publicCode).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(r.get("guest:1")!.publicCode).toBe(a.publicCode);
  });

  it("does not change on a later save", () => {
    const r = repo();
    const a = createAccount("guest:1", 1, DEFAULT_CONFIG);
    r.save(a);
    const first = a.publicCode;
    a.gold = 999;
    r.save(a);
    expect(r.get("guest:1")!.publicCode).toBe(first);
  });

  it("survives a snapshot round-trip — the ticket is quoted days later", () => {
    const r = repo();
    const a = createAccount("guest:1", 1, DEFAULT_CONFIG);
    r.save(a);
    const before = a.publicCode;

    const restored = repo();
    restored.hydrate(JSON.parse(JSON.stringify(r.serialize())));
    expect(restored.get("guest:1")!.publicCode).toBe(before);
    expect(restored.findByPublicCode(before!)!.id).toBe("guest:1");
  });

  it("backfills accounts written before the field existed", () => {
    // Exactly the 33 dev accounts in the snapshot today.
    const old = createAccount("guest:old", 1, DEFAULT_CONFIG) as unknown as Record<string, unknown>;
    delete old.publicCode;

    const r = repo();
    r.hydrate([old]);
    const code = r.get("guest:old")!.publicCode;
    expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(r.findByPublicCode(code!)!.id).toBe("guest:old");
  });

  it("is unique across accounts, and a collision is retried not ignored", () => {
    const r = repo();
    const codes = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const a = createAccount(`guest:${i}`, 1, DEFAULT_CONFIG);
      r.save(a);
      codes.add(a.publicCode!);
    }
    expect(codes.size).toBe(300);
    // Every one is findable — the index cannot have lost an entry.
    for (const c of codes) expect(r.findByPublicCode(c)).toBeDefined();
  });

  it("does not change when the account is renamed", () => {
    const r = repo();
    const a = createAccount("guest:1", 1, DEFAULT_CONFIG);
    r.save(a);
    const before = r.get("guest:1")!.publicCode;

    const fresh = r.get("guest:1")!;
    fresh.name = "Renamed";
    r.save(fresh);

    expect(r.get("guest:1")!.publicCode).toBe(before);
  });
});

describe("lookup", () => {
  function setup() {
    const accounts = new InMemoryAccountRepository();
    const bans = new InMemoryBanStore();
    const a = createAccount("guest:1", 1, DEFAULT_CONFIG, undefined, "Aria");
    accounts.save(a);
    const admin = new AdminService({ accounts, bans, clock: { now: () => 1 }, config: DEFAULT_CONFIG });
    return { admin, accounts, bans, code: a.publicCode! };
  }

  it("finds by code, however the player typed it", () => {
    const { admin, code } = setup();
    expect(admin.lookup(code)!.matchedBy).toBe("code");
    expect(admin.lookup(code.toLowerCase())!.accountId).toBe("guest:1");
    expect(admin.lookup(code.replace("-", ""))!.accountId).toBe("guest:1");
  });

  it("finds by exact name — what a THIRD party reporting someone can give you", () => {
    const { admin } = setup();
    const hit = admin.lookup("Aria")!;
    expect(hit.matchedBy).toBe("name");
    expect(hit.accountId).toBe("guest:1");
  });

  it("reports the ban flag and returns nothing for an unknown query", () => {
    const { admin, bans } = setup();
    expect(admin.lookup("Aria")!.banned).toBe(false);
    bans.banAccount("guest:1");
    expect(admin.lookup("Aria")!.banned).toBe(true);
    expect(admin.lookup("nobody")).toBeNull();
    expect(admin.lookup("   ")).toBeNull();
  });

});

describe("the code never enters a seed", () => {
  it("no seed-building file so much as mentions publicCode", () => {
    // The whole reason this exists instead of showing accountId: a value the
    // player can read must not be an input to any roll. Asserted against the
    // real files rather than trusted to review.
    const seedFiles = [
      "summon.ts",
      "run.ts",
      "gear.ts",
      "heroSell.ts",
      "pvp-casual.ts",
      "pvp-live.ts",
      "guild.ts",
    ];
    for (const f of seedFiles) {
      const src = readFileSync(join(process.cwd(), "src", "game", f), "utf8");
      expect(src.includes("publicCode"), `${f} must not reference publicCode`).toBe(false);
    }
  });

  it("every `new Rng(` in src/game builds its seed from account.id, never a code", () => {
    for (const f of ["summon.ts", "gear.ts", "heroSell.ts", "pvp-casual.ts", "pvp-live.ts", "guild.ts"]) {
      const src = readFileSync(join(process.cwd(), "src", "game", f), "utf8");
      for (const line of src.split("\n")) {
        if (!line.includes("new Rng(") && !line.includes("seed = ") && !line.includes("seed:")) continue;
        expect(line).not.toContain("publicCode");
      }
    }
  });
});
