/**
 * Where a team select was opened: the island, its stage row and the
 * difficulty - enough for Adventure to open the same team select again.
 *
 * A START BATTLE the server refuses (energy, a row gate) sends App back to
 * its home phase, which mounts Adventure afresh - on the world map, with the
 * team select the player pressed START on gone. App hands this back (`AdventureResume`),
 * and Adventure opens there instead. The team itself is the account's
 * `activeTeam` on the server, so it is still what the player picked.
 */
export interface PrepPlace {
  region: string;
  stage: number;
  difficulty: "normal" | "hard";
}

/** A team select to reopen, and what to call once it is open - so a later visit opens on the map. */
export interface AdventureResume {
  place: PrepPlace;
  done: () => void;
}

/**
 * The team select a START came from, out of what Adventure hands App's
 * startBattle: the island it was pressed on and the row (`official.location`).
 * null for a start that came from no region menu.
 */
export function prepPlaceOf(
  island: string | null,
  official: { location: number } | null,
  difficulty: "normal" | "hard",
): PrepPlace | null {
  return island && official ? { region: island, stage: official.location, difficulty } : null;
}
