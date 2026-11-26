/**
 * Every RNG seed in the game, derived from the server's secret salt.
 *
 * Seeds leave the server: the summon result, a run's `seeds`, and every
 * battle log's `battle-start` event (manual battles, runs, replays, PvP). They
 * used to be the salt followed by readable parts —
 * `${seedSalt}:${accountId}:summon:${nonce}` — so one summon response was
 * enough to read the salt off and precompute every later summon, drop and
 * gear roll (seed-salt.ts explains why the salt is the only thing that
 * stops that).
 *
 * A seed is now HMAC-SHA512(salt, parts), hex, truncated to 128 bits. A seed
 * that reaches a player says nothing about the salt, and knowing one seed
 * does not give the next. The parts stay the same per call site, so what a
 * seed is keyed on (account, counter, kind) is unchanged.
 *
 * tweetnacl's SHA-512 because this module is plain game code: synchronous,
 * no `node:crypto`, the same result everywhere it runs.
 */
import nacl from "tweetnacl";

const BLOCK = 128; // SHA-512 block size, bytes
const encoder = new TextEncoder();

function hmacSha512(key: Uint8Array, message: Uint8Array): Uint8Array {
  const k = key.length > BLOCK ? nacl.hash(key) : key;
  const inner = new Uint8Array(BLOCK + message.length);
  const outer = new Uint8Array(BLOCK + 64);
  for (let i = 0; i < BLOCK; i++) {
    const byte = k[i] ?? 0;
    inner[i] = byte ^ 0x36;
    outer[i] = byte ^ 0x5c;
  }
  inner.set(message, BLOCK);
  outer.set(nacl.hash(inner), BLOCK);
  return nacl.hash(outer);
}

/** The seed for one roll: `parts` say what it is for (account, kind, counter...). */
export function seedFor(salt: string, ...parts: Array<string | number>): string {
  const mac = hmacSha512(encoder.encode(salt), encoder.encode(parts.join(":")));
  let hex = "";
  for (let i = 0; i < 16; i++) hex += mac[i]!.toString(16).padStart(2, "0");
  return hex;
}
