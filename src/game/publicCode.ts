/**
 * The public account code — the identifier a player can read off their screen
 * and quote in a support ticket.
 *
 * WHY NOT JUST SHOW `accountId`. Three independent reasons, any one enough:
 *  - an account id may embed a FOREIGN identifier (older saves hold ids
 *    built from an outside sign-in), which ties the game account to an
 *    identity outside the game
 *  - it feeds every RNG seed in the game (`seedFor(seedSalt, account.id, …)`, seed.ts).
 *    Publishing it narrows a seed to one unknown — the salt — where before it
 *    had two. **This code must therefore NEVER enter a seed.** It is not used
 *    anywhere outside display and lookup, and `tests/game/public-code.test.ts`
 *    asserts that no seed-building call site references it.
 *  - an id never changes, so an id built from an outside identity names the
 *    OLD one for ever, so it is misleading as well as unsafe
 *
 * The code is therefore SEPARATE and random — not derived from the account id,
 * which would tie it back to the thing it exists to replace.
 */
import { randomBytes } from "node:crypto";

/**
 * Crockford Base32: no `I`, `L`, `O` or `U`.
 *
 * The first three are dropped because they are unreadable aloud and
 * unretypeable from a screenshot (`0`/`O`, `1`/`I`/`l`). `U` is dropped so no
 * unintended word can appear in a code the player is asked to read out.
 */
export const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Characters per code, before the separator. 32^8 ≈ 1.1e12. */
export const CODE_LENGTH = 8;

/** Where the dash goes: `XXXX-XXXX` reads and dictates better than `XXXXXXXX`. */
const GROUP = 4;

/** Injectable for tests — the default is the real CSPRNG. */
export type RandomBytes = (n: number) => Uint8Array;

/**
 * One code, uniformly distributed. A byte is 0-255 and the alphabet has 32
 * entries, so `& 31` is exactly uniform with no rejection loop needed.
 */
export function generatePublicCode(random: RandomBytes = randomBytes): string {
  const bytes = random(CODE_LENGTH);
  let out = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += CODE_ALPHABET[bytes[i]! & 31];
  }
  return format(out);
}

function format(raw: string): string {
  return `${raw.slice(0, GROUP)}-${raw.slice(GROUP)}`;
}

/**
 * Canonical form for comparison, forgiving of how a human typed it.
 *
 * Beyond case and separators this applies Crockford's own substitutions —
 * `O` reads as `0`, `I` and `L` as `1` — so a player who says "oh" where the
 * screen showed a zero still gets found rather than told their code is wrong.
 * Those letters are not in the alphabet, so the mapping is unambiguous.
 */
export function normalizePublicCode(input: string): string {
  const cleaned = input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, "")
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1");
  return cleaned.length === CODE_LENGTH ? format(cleaned) : cleaned;
}

/** Does this look like a code at all? Used to decide lookup order, not to validate. */
export function looksLikePublicCode(input: string): boolean {
  const c = normalizePublicCode(input).replace("-", "");
  return c.length === CODE_LENGTH && [...c].every((ch) => CODE_ALPHABET.includes(ch));
}
