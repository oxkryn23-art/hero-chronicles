/**
 * Names nobody may take: the ones a player would read as
 * the game itself or its staff speaking - "Admin", "Support", "Hero
 * Chronicles" - and the name a deleted account is shown under ("Deleted player"),
 * so nobody can pose as one.
 *
 * Compared on a FOLDED form, so the look-alikes the name charset allows
 * (letters, digits, space, _ and -) fold together:
 *  - case: "ADMIN" = "admin";
 *  - separators: spaces, "_" and "-" are dropped ("Hero_Chron-icles" = "herochronicles");
 *  - digits that read as letters: 0 -> o, 1 -> l, 3 -> e, 4 -> a, 5 -> s, 7 -> t;
 *  - "i" and "l" (and so "1" and "I") are one letter - in many fonts they are.
 *
 * A word is refused when the folded name IS it, or - for the longer words -
 * starts or ends with it ("AdminBob", "Official_Support"). Short words
 * ("mod", "gm", "dev") only as the whole name: as a part they are in too
 * many real names ("Modesty", "Devon"). A word inside a name ("Badminton")
 * is allowed - refusing it would refuse real words for nothing.
 *
 * The same rule serves guild names and tags (guild.ts).
 */

/** Words refused as the whole name, or as its start or end. Folded form (see `foldName`). */
const RESERVED_LONG = [
  "admin",
  "administrator",
  "moderator",
  "support",
  "herochronicles",
  "heroofsol",
  "system",
  "official",
  "developer",
  "gamemaster",
  "operator",
  "deletedplayer",
].map(fold);

/** Words refused only as the whole name. */
const RESERVED_WHOLE = ["staff", "mod", "mods", "gm", "dev", "devs", "team", "owner", "server", "hc", "root", "help", "helpdesk"].map(fold);

/** What a deleted account's chat lines show instead of the name it had (chat.ts). */
export const DELETED_PLAYER_NAME = "Deleted player";

/** The folded form two names are compared in. */
export function foldName(raw: string): string {
  return fold(raw);
}

function fold(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s_-]+/g, "")
    .replace(/0/g, "o")
    .replace(/[1i]/g, "l")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t");
}

/** Whether a player or guild name (or tag) is one of the reserved ones. */
export function isReservedName(raw: string): boolean {
  const f = fold(raw);
  if (!f) return false;
  if (RESERVED_WHOLE.includes(f)) return true;
  return RESERVED_LONG.some((w) => f === w || f.startsWith(w) || f.endsWith(w));
}
