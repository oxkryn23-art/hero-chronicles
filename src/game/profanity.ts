/**
 * The one profanity list, and the two different things done with it.
 *
 * It lives in its own module rather than in `chat.ts` because names are the
 * other caller and a guild has nothing to do with chat — `guild.ts` importing
 * "chat" to validate a tag would be a lie about what depends on what.
 *
 * Starter set, user-extendable. Not exhaustive; a real filter would be a
 * maintained service. Since 2026-10-18 (alpha.4.1) it holds racist and sexual
 * slurs as well, and both callers see through the usual disguises: digits for
 * letters (`n1gg3r`), accents (`fück`), look-alike Cyrillic letters, and a
 * letter held down (`fuuuck`). A NAME is checked harder still - spaced out
 * (`n i g g e r`), glued to another word (`BigNigga`, `xXniggerXx`) - because a
 * name is shown for ever and a message is starred out.
 */

/** General profanity: the words the chat stars out and no name may hold. */
const GENERAL = [
  "fuck", "fucker", "fucked", "fuckin", "fucking", "motherfucker", "shit", "shitty", "shitting",
  "bitch", "bitches", "asshole", "dick", "cunt", "bastard", "slut", "whore", "twat", "wanker",
  "retard",
];

/** Racist and other hate slurs. */
const SLURS = [
  "nigger", "nigga", "niggah", "nigguh", "niga", "nigah", "nigr", "nigers", "negroid",
  "coon", "chink", "gook", "spic", "spick", "wetback", "kike", "raghead", "towelhead", "sandnigger", "paki", "beaner", "jigaboo",
  "porchmonkey", "junglebunny", "zipperhead", "faggot", "fag", "dyke", "tranny", "kkk",
  "whitepower", "siegheil", "heilhitler",
];

/** Sexual words and insults. */
const SEXUAL = [
  "penis", "vagina", "pussy", "cock", "cum", "cumming", "cumshot", "blowjob", "handjob", "rape",
  "raped", "raping", "rapist", "porn", "porno", "dildo", "anal", "anus", "boobs", "tits",
  "titties", "horny", "milf", "hentai", "orgasm", "jizz", "clit", "pedo", "pedophile", "paedo",
  "paedophile", "incest", "molest", "molested", "molester", "sex", "sexy", "nude", "nudes", "xxx",
  "bdsm", "fellatio", "cunnilingus", "masturbate",
];

const WORDS = [...GENERAL, ...SLURS, ...SEXUAL];

/**
 * One word as a pattern that lets every letter be held down: `fuck` is
 * `f+u+c+k+`, so `fuuuck` is the same word while `nigger` still needs its two
 * g's (`niger` - a country - stays out). A word of one letter repeated
 * (`xxx`, `kkk`) is taken as written: held, it was every run of three or more
 * (`xxxxxxxx` refused as a name that only broke the length rule).
 */
const held = (w: string) => (/^(.)\1+$/.test(w) ? w : [...w].map((ch) => `${ch}+`).join(""));

/**
 * A plural is the only ending added to every word: `niggers`, `dicks`. Any
 * other form is a word of the list of its own (`raped`, `fucking`) - a general
 * `-er` or `-ed` turned real words into slurs (`Spicer`, `cocked`, `spiced`).
 */
const WORD_RE = new RegExp(`\\b(?:${WORDS.map(held).join("|")})(?:s|z)?\\b`, "g");

/**
 * The slurs a name may not hold even GLUED to other letters (`xXniggerXx`,
 * `IHateFaggots`). Kept to the few that sit inside no common English word:
 * `nigg` not after an `s` nor before an `l` (snigger, niggle), `faggot`, `kkk`.
 */
const EMBEDDED_RE = /(?<!s)n+i+g+g+(?!l)|f+a+g+g*o+t+|k{3,}/;

/**
 * The single-g slur glued to an ending (`nigerska`, `nigerboy`). `niger` with
 * one g is a country and the root of `Nigeria`, `Nigerian`, `Nigerien`, so it
 * is refused only when a letter follows it and that letter is not an `i`.
 * `Niger` alone passes, and so does `Niger Delta`: this is asked of the words
 * as they stand, never of the name with its spaces taken out. The whole-word
 * single-g forms (`niga`, `nigah`, `nigr`, `nigers`) are in SLURS; `niga` is
 * not caught glued, because `Niigata` holds it.
 */
const EMBEDDED_NIGER_RE = /n+i+g+e+r+(?=[a-z])(?!i)/;

/**
 * Digits and symbols written for letters. `1` is tried as both i and l, and
 * everything is tried once more as written (`Cumshot99` is not `cumshotgg`).
 */
const LEET: Record<string, string> = {
  "0": "o", "3": "e", "4": "a", "5": "s", "6": "g", "7": "t", "8": "b", "9": "g",
  "@": "a", "$": "s", "!": "i", "|": "i", "€": "e",
};

/** How a `1` is read - or null: digits and symbols read as written. */
type Reading = "i" | "l" | null;
const READINGS: readonly Reading[] = ["i", "l", null];

/** Cyrillic and Greek letters drawn like Latin ones. */
const LOOKALIKE: Record<string, string> = {
  "а": "a", "е": "e", "о": "o", "р": "p", "с": "c", "у": "y", "х": "x", "і": "i", "ј": "j",
  "ѕ": "s", "к": "k", "м": "m", "н": "h", "т": "t", "в": "b", "ԁ": "d", "ɡ": "g",
  "α": "a", "ο": "o", "ν": "v", "ι": "i", "κ": "k", "τ": "t", "ρ": "p",
};

/**
 * The text as the list reads it, ONE character for one: lower case, accents
 * dropped (`ü` -> `u`), look-alikes and digits read as the letters they stand
 * for. Same length as the input, so a match found here is starred out at the
 * same place in the original.
 */
function fold(text: string, one: Reading): string {
  let out = "";
  for (const raw of text) {
    // A character outside the BMP is two code units: keep the count equal.
    if (raw.length !== 1) {
      out += "  ".slice(0, raw.length);
      continue;
    }
    const lower = raw.toLowerCase();
    const ch = lower.length === 1 ? lower : raw;
    if (ch === "1" && one) {
      out += one;
      continue;
    }
    const mapped = (one ? LEET[ch] : undefined) ?? LOOKALIKE[ch];
    if (mapped) {
      out += mapped;
      continue;
    }
    const base = ch.normalize("NFKD")[0] ?? ch;
    out += /[a-z]/.test(base) ? base : ch;
  }
  return out;
}

/** Replace whole-word profanity with asterisks of the same length. */
export function censor(text: string): string {
  const marks = new Array<boolean>(text.length).fill(false);
  for (const one of READINGS) {
    // matchAll copies WORD_RE's lastIndex, which a .test() elsewhere left set.
    WORD_RE.lastIndex = 0;
    for (const m of fold(text, one).matchAll(WORD_RE)) {
      for (let i = m.index; i < m.index + m[0].length; i++) marks[i] = true;
    }
  }
  if (!marks.includes(true)) return text;
  let out = "";
  for (let i = 0; i < text.length; i++) out += marks[i] ? "*" : text[i];
  return out;
}

/**
 * Does a NAME contain profanity?
 *
 * A name is not censored the way a message is. A message survives with
 * asterisks in it; a name is permanent, unique, and hangs off the player in
 * every leaderboard — "F***" as someone's name is the thing to prevent, not
 * the fix. So this reports, and the caller refuses.
 *
 * Matching is whole-word on the SAME list, deliberately, and not a substring
 * scan: "Scunthorpe" contains one of these words and is a real place, while
 * "Bitch" as a name is caught by the word rule alone. What a name gets on top:
 *  - its words split where the case turns (`BigNigga` is `Big Nigga`), and
 *    separators and digits that stand for no letter fold to spaces;
 *  - single letters standing apart are read together (`n i g g e r`,
 *    `f.u.c.k`), and so is the whole name with its spaces taken out
 *    (`nig ger`);
 *  - the few slurs no common word contains are caught glued to anything
 *    (EMBEDDED_RE), and the single-g one glued to an ending other than
 *    `Nigeria`'s (EMBEDDED_NIGER_RE), on the name NOT split where the case
 *    turns, so `NigerSka` is one glued word and not `Niger Ska`.
 */
export function nameHasProfanity(name: string): boolean {
  const split = name.replace(/([a-z])([A-Z])/g, "$1 $2");
  for (const one of READINGS) {
    const words = fold(split, one).replace(/[^a-z]+/g, " ").trim();
    const joined = words.replace(/\b([a-z])\s+(?=[a-z]\b)/g, "$1");
    const compact = words.replace(/ /g, "");
    for (const text of [words, joined, compact]) {
      // WORD_RE is /g, so .test() advances lastIndex and every other call
      // would lie. Reset before using it as a predicate.
      WORD_RE.lastIndex = 0;
      if (WORD_RE.test(text)) return true;
    }
    if (EMBEDDED_RE.test(compact)) return true;
    const unsplit = fold(name, one).replace(/[^a-z]+/g, " ").trim();
    const unsplitJoined = unsplit.replace(/\b([a-z])\s+(?=[a-z]\b)/g, "$1");
    if (EMBEDDED_NIGER_RE.test(unsplit) || EMBEDDED_NIGER_RE.test(unsplitJoined)) return true;
  }
  return false;
}
