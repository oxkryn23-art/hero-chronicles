/**
 * Sprite-sheet prefetch for the pre-battle / pre-PvP loading screen.
 *
 * WHY THIS EXISTS. Before this, the loading screen (App.svelte's `phase =
 * "loading"`) only ever waited on the SERVER round-trip — `<Battle>` and with
 * it `<BattleSpriteScene>` mount only once `phase = "battle"`, so every sprite
 * sheet was fetched AFTER the loading screen was already gone: on a slow link
 * the fight opened with characters still drawing themselves in. This pulls the
 * network part of that forward, into the screen that exists to hide it.
 *
 * WHAT IT IS NOT. It does not touch Phaser, does not need a GL context, and
 * does not hand anything to the scene — it only warms the browser's own HTTP
 * cache, so that when `BattleSpriteScene.js` later asks its loader for the
 * exact same URLs (built by the exact same `sheetUrl()`), they resolve from
 * cache instead of the network. That is also why it is safe to run before the
 * battle component exists at all. The GPU-upload half of the problem is a
 * separate mechanism (`BattleSpriteScene.js`'s `_forceGpuUpload`/`warmChars`).
 *
 * NEVER BLOCKING. Every entry point is bounded by its own timeout and nothing
 * here ever rejects: a 404, an offline device, or a sheet that is simply too
 * big to arrive in time all degrade to exactly the pre-existing behaviour
 * (the scene fetches it itself, a moment later). A prefetch that "times out"
 * is deliberately NOT aborted — see prefetchSprites().
 */
import type { BattleState } from "./api";
import { defaultViewFor, hasSheet, sheetUrl, specOf } from "./heroAnims";

/**
 * How long each entry point is willing to WAIT (ms) — not how long a download
 * may take (see prefetchSprites: an unfinished fetch keeps running).
 *
 * Deliberately short. A cache hit resolves in single-digit ms, and a genuinely
 * cold multi-MB sheet on a slow link will not arrive inside ANY tolerable
 * loading screen — so the number's real job is to bound the worst case, not to
 * guarantee the fetch. Waiting longer than this only pays off in the narrow
 * band where the sheet arrives just after the deadline, while costing every
 * player on a broken/offline asset the full wait.
 *
 * `pve` sits alongside App.svelte's existing 650ms `minDelay` floor for the
 * same screen, so the worst case it can add on top of today is ~850ms.
 * `ranked` is the shortest by a wide margin: a live ranked match has a real
 * server-side turn timer already running, so a loading screen there is
 * spending the player's own clock.
 */
export const PREFETCH_TIMEOUT_MS = {
  pve: 1500,
  casual: 1000,
  ranked: 600,
} as const;

/**
 * Minimum time the loading screen stays up (ms), so a fully-cached entry does
 * not flash a loading screen for 30ms and read as a glitch. Chosen over
 * "don't show it at all below a threshold" because that needs the decision
 * BEFORE the work is done (you cannot know it will be fast) — which would
 * mean either showing nothing and popping the screen in late anyway, or a
 * second, competing gate. A floor is what App.svelte already does for PvE
 * entry (`minDelay(650)`), so this keeps one pattern rather than two.
 */
export const MIN_LOADING_MS = {
  casual: 500,
  ranked: 400,
} as const;

/** One unit to prefetch for: its heroId + which side it fights on (the side
 *  decides the view — see heroAnims' defaultViewFor). */
export type PreloadUnit = { char: string; side: "ally" | "enemy" };

/**
 * The de-duplicated idle-sheet URLs for `units`. Idle only: it is the sheet
 * every unit needs the instant the fight opens, and the one whose absence is
 * actually visible (a missing attack sheet is fetched lazily mid-swing and
 * already has its own handling in BattleSpriteScene.js). A char with no sheet
 * at all (a static-art unit) or no idle spec is skipped silently — it has
 * nothing to prefetch.
 */
export function idleSheetUrls(units: PreloadUnit[]): string[] {
  const urls = new Set<string>();
  for (const { char, side } of units) {
    if (!hasSheet(char) || !specOf(char, "idle")) continue;
    urls.add(sheetUrl(char, "idle", defaultViewFor(char, side)));
  }
  return [...urls];
}

export type PrefetchResult = { total: number; loaded: number; timedOut: boolean };

/**
 * Fetch `urls` into the browser's HTTP cache, waiting at most `timeoutMs`.
 * Resolves — never rejects — with what actually made it.
 *
 * On timeout the in-flight fetches are deliberately left RUNNING (no
 * AbortController): aborting would throw away a partial download that the
 * scene is about to ask for again seconds later, making the timeout actively
 * worse than not prefetching at all. Stopping the WAIT is the whole point;
 * stopping the DOWNLOAD would be counterproductive.
 *
 * The body is read (`.blob()`) rather than just awaiting the response headers
 * — a response whose body is never consumed is not guaranteed to be stored,
 * and headers-only tells us nothing about whether the bytes arrived.
 */
export async function prefetchSprites(
  urls: string[],
  opts: { timeoutMs: number; onProgress?: (done: number, total: number) => void },
): Promise<PrefetchResult> {
  const total = urls.length;
  const { timeoutMs, onProgress } = opts;
  if (total === 0) {
    onProgress?.(0, 0);
    return { total: 0, loaded: 0, timedOut: false };
  }

  let loaded = 0;
  let settled = false; // stop reporting progress once the caller has moved on
  onProgress?.(0, total);

  const one = (url: string) =>
    fetch(url)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (!b) return;
        loaded += 1;
        if (!settled) onProgress?.(loaded, total);
      })
      // Offline / 404 / CORS — the scene's own loader handles it exactly as it
      // did before this file existed. Never surfaced to the player.
      .catch(() => {});

  const all = Promise.all(urls.map(one));
  let timedOut = false;
  await Promise.race([
    all,
    new Promise<void>((r) =>
      setTimeout(() => {
        timedOut = true;
        r();
      }, timeoutMs),
    ),
  ]);
  settled = true;
  return { total, loaded, timedOut };
}

/**
 * Best-effort heroIds for the units in a battle state, for the cases where the
 * client cannot know the roster ahead of the server's answer (Tower's
 * generated floors, a ranked opponent's team). A unit only carries a display
 * NAME at this layer; every live hero/monster's name lowercases to its own
 * heroId, which is exactly what Battle.svelte's own `idOf()` falls back to.
 * Anything that does not resolve to a real sheet is dropped — this is an
 * optimisation, so a miss costs nothing beyond not prefetching that one unit.
 */
export function unitsFromState(state: BattleState | null | undefined): PreloadUnit[] {
  // Only the "awaiting" branch carries a roster at all — a state that arrives
  // already finished has nothing to render, let alone prefetch.
  if (!state || state.status !== "awaiting") return [];
  const out: PreloadUnit[] = [];
  for (const u of state.allies) out.push({ char: u.name.toLowerCase(), side: "ally" });
  for (const u of state.enemies) out.push({ char: u.name.toLowerCase(), side: "enemy" });
  return out.filter((u) => hasSheet(u.char));
}
