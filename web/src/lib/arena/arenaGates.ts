/**
 * The Arena's gates (the developer, 2026-10-29: the Arena on Nelychbo's level -
 * the same feeling, not a copy). Pressing the Arena island flies the camera
 * onto it as onto Nelychbo, and the colosseum close up is the screen: every
 * mode is a gate standing on its own landmark of the painted colosseum, with
 * what it is, its state and - when it cannot be used - why, all on the gate.
 *
 * Pure: what each gate says and whether it is locked, from what the client
 * already holds (the account, the queue, the event's view). The server still
 * checks every start; a lock only stops a press the client knows is pointless
 * (`use:lockHint`).
 */
import type { AccountView, RankedQueueView, TrialView } from "../api";
import { blockedReason } from "../social/trialEvent";
import { formatSpan } from "../social/eventLayout";

export type GateId = "ranked" | "casual" | "trial" | "shop" | "board";

/** The colosseum's band of world-map-4096, as fractions of the map: where the close-up centres it, and how much of the map it is. */
export const ARENA_ISLE = {
  /** The island's middle. */
  focusX: 0.5073,
  focusY: 0.4645,
  /** Its land's width and height (1126 x 891 px of the 4096 x 2284 map). */
  w: 0.2749,
  h: 0.3901,
} as const;

/**
 * The Arena island's baked name plaque, as world/worldRegions.js PLAQUES.arena
 * has it (fractions of the map, the label's size in the map's native 3712 px
 * height) - copied, because that file is untyped JS; arenaGates.test.ts fails
 * on any difference.
 */
export const ARENA_PLAQUE = { cx: 0.5080, cy: 0.5543, fontFrac: 100 / 3712 } as const;

export interface Gate {
  id: GateId;
  name: string;
  /** Under the hover card's title: one line on what the gate is for. */
  blurb: string;
  icon: string;
  /** The icon is drawn on black (vs-swords): screen-blended into the medallion. */
  onBlack?: boolean;
  /** Where it stands, a fraction of world-map-4096 - each on a landmark of the painted island, measured off the map. */
  x: number;
  y: number;
  /** Ranked, the headline: the royal gate, a larger medallion. */
  big?: boolean;
  /** What a press does: open the gate's panel here, or another window. */
  opens: "panel" | "window";
}

/**
 * Five gates in a ring round the colosseum, evenly spread: the royal gate on
 * top, a tower on either side (the left tower, the banner tower on the right -
 * mirrored about the island's middle) and the two shrines in front. Since the
 * sixth gate went, nothing stands in the middle and no side is left empty.
 */
export const GATES: readonly Gate[] = [
  { id: "ranked", name: "RANKED", blurb: "Live match against a real player's team. Win Arena Points, Gold and Elo.",
    icon: "/hud/arena-points.png", x: 0.5134, y: 0.3529, big: true, opens: "panel" }, // the royal gate
  { id: "casual", name: "CASUAL", blurb: "A match against an NPC team. Gold and XP, no Elo - for quests and practice.",
    icon: "/ui/achievements/first-win.png", x: 0.6008, y: 0.4405, opens: "panel" }, // the banner tower, right
  { id: "trial", name: "CHAMPION'S TRIAL", blurb: "The event: both players get a drawn four at level 20. Its ladder's top is paid at the end.",
    icon: "/ui/achievements/arena-rise.png", x: 0.5676, y: 0.5609, opens: "window" }, // the star crystal
  { id: "shop", name: "ARENA SHOP", blurb: "Spend the Arena Points ranked wins pay.",
    icon: "/hud/shop.png", x: 0.4460, y: 0.5609, opens: "window" }, // the purple shrine
  { id: "board", name: "LEADERBOARD", blurb: "The best players by Elo, and the guilds.",
    icon: "/hud/ranking.png", x: 0.4138, y: 0.4405, opens: "window" }, // the tower, left
];

export const NO_TEAM = "Pick a team before entering the Arena.";

export interface GateFacts {
  account: Pick<AccountView, "pvpRating" | "pvpWins" | "pvpLosses" | "energy" | "activeTeam" | "arena">;
  queue: RankedQueueView | null;
  energyCost: number;
  /** The event's view, null while it loads; `trialFailed` once it could not be read. */
  trial: TrialView | null;
  trialFailed?: boolean;
  /** Server time now (the event's `serverNow`, carried forward). */
  now: number;
  pvpOpen: boolean;
}

export interface GateState {
  /** The line under the gate's name. */
  status: string;
  /** Why it cannot be pressed now, or null. */
  lock: string | null;
  /** A search is running: the gate shows a live dot. */
  live: boolean;
}

/** Ranked's own queue only - the event's search runs in the Event window. */
export const rankedQueued = (q: RankedQueueView | null): boolean => q?.status === "queued" && q.mode !== "trial";

export function gateState(id: GateId, f: GateFacts): GateState {
  const noTeam = (f.account.activeTeam?.length ?? 0) === 0;
  const a = f.account;
  switch (id) {
    case "ranked": {
      if (rankedQueued(f.queue)) return { status: `Searching... ${Math.floor((f.queue?.waitedMs ?? 0) / 1000)}s`, lock: null, live: true };
      return { status: `Elo ${a.pvpRating} · ${a.pvpWins ?? 0} - ${a.pvpLosses ?? 0}`, lock: noTeam ? NO_TEAM : null, live: false };
    }
    case "casual": {
      const lock = noTeam ? NO_TEAM : a.energy < f.energyCost ? `Not enough energy - a match costs ${f.energyCost}.` : null;
      return { status: `${f.energyCost} energy · Gold + XP`, lock, live: false };
    }
    case "shop":
      return { status: `${(a.arena?.points ?? 0).toLocaleString("en-US")} Arena Points`, lock: null, live: false };
    case "board":
      return { status: "Best players by Elo", lock: null, live: false };
    case "trial":
      return trialGate(f);
  }
}

function trialGate(f: GateFacts): GateState {
  const v = f.trial;
  // could not be read: the Event window says why itself
  if (f.trialFailed) return { status: "Open the event", lock: f.pvpOpen ? null : blockedReason(null, false), live: false };
  if (!v) return { status: "...", lock: null, live: false };
  const searching = f.queue?.status === "queued" && f.queue.mode === "trial";
  if (searching) return { status: "Searching...", lock: null, live: true };
  const blocked = blockedReason(v, f.pvpOpen);
  if (v.phase === "running" && v.endsAt !== null) {
    const left = Math.max(0, v.me.dailyLimit - v.me.rewardedToday);
    return { status: `ends in ${formatSpan(v.endsAt - f.now)} · ${left} left today`, lock: blocked, live: false };
  }
  if (v.phase === "upcoming" && v.startsAt !== null) {
    return { status: `starts in ${formatSpan(v.startsAt - f.now)}`, lock: `${blocked} It starts in ${formatSpan(v.startsAt - f.now)}.`, live: false };
  }
  const status = v.phase === "paused" ? "paused" : v.phase === "ended" ? "over" : "no event now";
  return { status, lock: blocked, live: false };
}

/** What the world map's hover card says about the Arena island. */
export function arenaMapCard(account: Pick<AccountView, "pvpRating" | "pvpWins" | "pvpLosses">, open: boolean, lockedWhy: string) {
  return {
    title: "ARENA",
    kind: "PVP",
    text: "Casual, Ranked and the Champion's Trial - fight other players' teams.",
    line: open ? `Elo ${account.pvpRating} · ${account.pvpWins ?? 0} - ${account.pvpLosses ?? 0}` : lockedWhy,
    locked: !open,
  };
}
