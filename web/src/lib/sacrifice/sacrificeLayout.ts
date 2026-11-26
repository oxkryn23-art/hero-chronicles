/**
 * The SACRIFICE HALL's metrics and its rules, carried over from
 * SacrificeScene.js.
 *
 * The screen is the developer's own sketch: the XP target large on the left,
 * the roster narrow on the right, a mini window on a roster hero offering
 * SACRIFICE / SELL.
 *
 * ─── ECONOMY IS THE SERVER'S ───────────────────────────────────────────────
 * Nothing here computes an XP or gold amount, and nothing may. Every number
 * the window shows comes from /api/heroes/{sacrifice,sell}/quote and is held
 * verbatim, which is why a quote renders as "…" until the server answers: a
 * placeholder is honest, a client-side estimate that later disagrees with the
 * server's number is not.
 */
import { DESIGN_W, DESIGN_H, HEROES_BAR } from "../equipment/shared.js";
import { avatarOf, avatarMaskOf } from "../heroArt";
import { tilePortraitUrl } from "../bakedArt";
import { favoritesFirst } from "../favoritesFirst";

/*
 * ─── THE ONE WINDOW (redesign, 2026-10-11) ────────────────────────────────
 * The developer's raw sketch: one big window instead of the two panels. Top
 * left, the hero that receives the XP with its name, level and the XP bar,
 * and under it the (up to 8) heroes about to be fed. Top right, the heroes
 * that can be fed, Collection-style, lowest level first. Bottom, the HEROES
 * bar exactly as Heroes draws it - favourites first, paged by its arrows -
 * which picks the receiver: a press puts a hero in the slot, a second press
 * on the same hero empties it.
 *
 * Every avatar size here is one AVATAR_KINDS bakes (bakedArt.ts): 260 for
 * the slot, 144 for the grid (twice the old 72, the developer's call), 72 for
 * the small frames, 128 for the bar. A new size means a new bake of every hero.
 */
export const PANEL = { x: 28, y: 28, w: DESIGN_W - 56, h: DESIGN_H - 56 };
export const TITLE_CAP = 26;
export const HOME_SIZE = 52;

/** The receiver: the big slot, its text beside it, the fodder row under it. */
export const TARGET = {
  x: 88, headingY: 108,
  slot: 260, slotY: 140,
  textGap: 36, textW: 380,
  nameDY: 14, levelDY: 66, barDY: 116, barH: 22, numbersDY: 152, noteDY: 192,
};
/** The heroes about to be fed - up to MAX_FODDER small frames. */
export const FODDER_ROW = { x: 88, headingY: 426, y: 452, size: 72, gap: 14 };
export const BUTTONS = { x: 88, y: 552, w: 260, h: 58, gap: 20 };
/** The heroes that can be fed, Collection-style. Right edge on the bar's next arrow. */
const GRID_W = 4 * 144 + 3 * 24;
export const GRID = {
  // twice the old 72 (developer, 2026-10-11): four columns, three rows in view
  size: 144, spacing: 168, cols: 4, w: GRID_W,
  x: HEROES_BAR.chevronX + HEROES_BAR.chevronW / 2 - GRID_W,
  y: 140, h: 480, headingY: 108,
};

/** The most heroes one sacrifice takes - the developer's number. */
export const MAX_FODDER = 8;

/** A roster row's own portrait tile size - kept for the baked-size check. */
export const AVATAR = GRID.size;
export const TARGET_CONTENT = { portrait: TARGET.slot };

export const EMPTY_TARGET = "Select a hero below to receive the XP.";
export const EMPTY_GRID = ["No other heroes yet.", "Summon more to sacrifice or sell."];

export interface SacrificeHero {
  instanceId: string;
  name: string;
  level: number;
  maxLevel?: number;
  rarity?: string;
  element?: string | null;
  /** The hero's template id: what its head avatar's aura is seeded from. */
  heroId: string;
  portraitUrl?: string | null;
  avatarUrl?: string | null;
  avatarMaskUrl?: string | null;
  onActiveTeam?: boolean;
  onDefenseTeam?: boolean;
  /** Heroes' own favourite flag: the bar lists these first and dots them. */
  favorite?: boolean;
}

/**
 * The account flattened into what this screen needs. `onActiveTeam` /
 * `onDefenseTeam` are computed here, from the account's own teams, and kept
 * as two flags rather than one merged "fielded" so a row can say which team
 * holds the hero - the lock itself never distinguishes them. Both defense
 * teams, the Arena's and the guild war's, count as the defense team: the
 * server refuses to feed a hero on either.
 *
 * The head avatar rides along as every other hero tile gets it (heroArt.ts):
 * HeroTile paints it in the hero's own colours, a variant's included, and
 * falls back to the portrait only for a hero that has no avatar.
 */
export function sacrificeHeroes(account: {
  heroes?: readonly { instanceId: string; heroId: string; name: string; level: number; maxLevel?: number; rarity?: string; element?: string | null; favorite?: boolean }[];
  activeTeam?: readonly string[];
  defenseTeam?: readonly string[];
  guildDefenseTeam?: readonly string[];
}): SacrificeHero[] {
  const active = new Set(account.activeTeam ?? []);
  const defense = new Set([...(account.defenseTeam ?? []), ...(account.guildDefenseTeam ?? [])]);
  return (account.heroes ?? []).map((h) => ({
    instanceId: h.instanceId,
    name: h.name,
    level: h.level,
    maxLevel: h.maxLevel,
    rarity: h.rarity,
    element: h.element ?? null,
    heroId: h.heroId,
    portraitUrl: tilePortraitUrl(h.heroId),
    avatarUrl: avatarOf(h.heroId),
    avatarMaskUrl: avatarMaskOf(h.heroId),
    onActiveTeam: active.has(h.instanceId),
    onDefenseTeam: defense.has(h.instanceId),
    favorite: h.favorite === true,
  }));
}

/** Whole numbers, grouped, the way every readout in this screen shows them. */
export function fmt(n: number | null | undefined): string {
  return Number(n || 0).toLocaleString("en-US");
}

/**
 * The hero that receives the XP when the screen opens: the highest level that
 * can still GAIN any.
 *
 * Picking the highest level outright looked right and was wrong — on a
 * developed account that hero is usually AT maxLevel, and fusion.ts rejects a
 * max-level target outright, so the screen opened pre-loaded with an action
 * that always failed. Falls back to the plain highest only if every hero is
 * capped. Never a team restriction: the TARGET may be fielded, only the
 * FODDER may not.
 */
export function defaultTargetId(heroes: readonly SacrificeHero[]): string | null {
  if (!heroes.length) return null;
  const byLevel = [...heroes].sort((a, b) => b.level - a.level);
  const growable = byLevel.find((h) => h.level < (h.maxLevel ?? Infinity));
  return (growable ?? byLevel[0]).instanceId;
}

/**
 * A hero that may NOT be sacrificed or sold. Mirrors the server's own rule —
 * fusion.ts and heroSell.ts both reject a hero on EITHER team — because the
 * client must not offer what the server will refuse. Shown, never selectable.
 */
export function isLocked(hero: SacrificeHero): boolean {
  return !!(hero.onActiveTeam || hero.onDefenseTeam);
}

/** WHY a hero is locked, so the player knows where to go and fix it. The two
 *  flags stay separate only for this label, never for the decision above. */
export function lockLabel(hero: SacrificeHero): string {
  if (hero.onActiveTeam && hero.onDefenseTeam) return "BOTH TEAMS";
  if (hero.onDefenseTeam) return "DEFENSE TEAM";
  return "ACTIVE TEAM";
}

/** Everyone except the current target — a hero can never feed itself. */
export function rosterHeroes(
  heroes: readonly SacrificeHero[],
  targetId: string | null,
): SacrificeHero[] {
  return heroes.filter((h) => h.instanceId !== targetId);
}

/**
 * The confirm window's body for a WHOLE selection.
 *
 * One window for the batch, never one per hero — the developer's own explicit
 * requirement. It lives here, in the caller's own layer, exactly so an edit to
 * the shared confirm window (which only renders strings) cannot lose it.
 */
export function confirmBody(names: readonly string[]): string {
  const n = names.length;
  const list = n <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} +${n - 3} more`;
  return `${n} hero${n === 1 ? "" : "es"} will be permanently destroyed.\n${list}`;
}

/** Whether the confirm should say the reward is still being worked out. */
export function confirmNote(quoted: number | null, count: number): string | undefined {
  return quoted === null && count > 1 ? "Calculating reward…" : undefined;
}

/** A quote as it reads on screen: a dash with nothing selected, "…" until the
 *  server answers, and only then a number — never an estimate. */
export function quoteLabel(
  quoted: number | null,
  count: number,
  suffix: string,
): string {
  if (count === 0) return "—";
  if (quoted === null) return "…";
  return `+${fmt(quoted)} ${suffix}`;
}

/**
 * The heroes that can be fed, as the grid lists them: everyone but the
 * receiver, LOWEST LEVEL FIRST (the developer's order - the cheap ones are the
 * ones you feed), and the fielded ones after all the rest, since they cannot
 * be picked anyway. Ties keep the account's own order.
 */
export function fodderCandidates(
  heroes: readonly SacrificeHero[],
  targetId: string | null,
): SacrificeHero[] {
  const rest = rosterHeroes(heroes, targetId);
  const byLevel = (list: SacrificeHero[]) =>
    list.map((h, i) => ({ h, i })).sort((a, b) => a.h.level - b.h.level || a.i - b.i).map((x) => x.h);
  return [...byLevel(rest.filter((h) => !isLocked(h))), ...byLevel(rest.filter(isLocked))];
}

/** The bar's order: Heroes' own (favourites first), so the two bars match. */
export function barHeroes(heroes: readonly SacrificeHero[]): SacrificeHero[] {
  return favoritesFirst(heroes);
}

/**
 * One press on a grid hero: picked if it was not, unpicked if it was. A
 * ninth is refused, never swapped for the first - the player decides what
 * goes, not the order they pressed in.
 */
export function toggleFodder(
  selected: readonly string[],
  id: string,
  max = MAX_FODDER,
): { selected: string[]; refused: boolean } {
  if (selected.includes(id)) return { selected: selected.filter((x) => x !== id), refused: false };
  if (selected.length >= max) return { selected: [...selected], refused: true };
  return { selected: [...selected, id], refused: false };
}

/** The server's projection (quoteSacrifice's `projection`), as the bar reads it. */
export interface XpProjection {
  levelBefore: number;
  xpBefore: number;
  levelAfter: number;
  xpAfter: number;
  xpPerLevel: number;
  maxLevel: number;
}

/**
 * The XP bar, drawn from the SERVER's projection - nothing here adds XP up.
 *
 * Within one level it shows the progress the hero has (`base`) and what the
 * selection adds on top (`fill`). Across a level-up it shows "+N" levels and
 * then only the progress inside the level the hero ends on - the developer's
 * own description. At the cap the bar is full and says so.
 */
export function xpBar(p: XpProjection | null, gained: number | null): {
  levelsGained: number;
  base: number;
  fill: number;
  atCap: boolean;
  startsAtCap: boolean;
  progress: string;
} | null {
  if (!p) return null;
  const frac = (xp: number) => Math.max(0, Math.min(1, p.xpPerLevel > 0 ? xp / p.xpPerLevel : 0));
  const startsAtCap = p.levelBefore >= p.maxLevel;
  const atCap = p.levelAfter >= p.maxLevel;
  const levelsGained = p.levelAfter - p.levelBefore;
  if (atCap) {
    return { levelsGained, base: startsAtCap ? 1 : 0, fill: startsAtCap ? 0 : 1, atCap, startsAtCap, progress: "MAX LEVEL" };
  }
  const base = levelsGained > 0 ? 0 : frac(p.xpBefore);
  const fill = (levelsGained > 0 ? frac(p.xpAfter) : frac(p.xpAfter) - base);
  const shown = gained ? p.xpAfter : p.xpBefore;
  return { levelsGained, base, fill: Math.max(0, fill), atCap, startsAtCap, progress: `${fmt(shown)} / ${fmt(p.xpPerLevel)} XP` };
}

/** The SELL ALL confirmation - the developer's own words. `{gold}` is where the coin goes. */
export function sellConfirmBody(gold: number | null): string {
  return `You will receive ${gold === null ? "…" : fmt(gold)} gold {gold}. Do you want to continue?`;
}

export { DESIGN_W, DESIGN_H };

/**
 * SACRIFICE ALL and SELL ALL both take heroes off the account, and the server
 * refuses either when fewer than `minKept` would be left (fusion.ts FUSE_LAST,
 * heroSell.ts HERO_SELL_LAST; `config.fuse.minHeroesKept`). The buttons lock
 * with this reason instead of pressing into that refusal (lib/ui/lockHint.ts).
 */
export function keepLock(heroCount: number, picked: number, minKept: number): string | null {
  if (picked <= 0 || heroCount - picked >= minKept) return null;
  return `You must keep at least ${minKept} heroes (this would leave ${heroCount - picked})`;
}
