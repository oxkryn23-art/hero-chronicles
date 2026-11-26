/**
 * Names of deleted accounts, held for a while before anyone may take them.
 * Without the hold, the moment an account is deleted
 * someone else could register its name and be taken for that player - by
 * their friends, their guild, anyone who remembers the name from chat.
 *
 * Written by `pruneAccount` (account-delete.ts), the one purge every
 * deletion runs; read by POST /api/account/name before `setName`. Compared
 * case-insensitively, as names are unique (repository `findByName`).
 * Persisted, so a restart does not free every held name at once; emptied by
 * the full account reset (world.ts), which deletes every account anyway.
 */
import { TrackedStore, type Persistable } from "./repository";

export class ReleasedNameStore extends TrackedStore implements Persistable {
  /** lower-cased name -> held until (ms, server time). */
  private readonly held = new Map<string, number>();

  constructor(
    private readonly now: () => number,
    private readonly holdMs: number,
  ) {
    super();
  }

  /** Hold a deleted account's name for `holdMs` from now. */
  hold(name: string): void {
    const key = name.trim().toLowerCase();
    if (!key) return;
    this.touch();
    const now = this.now();
    for (const [k, until] of this.held) if (until <= now) this.held.delete(k);
    this.held.set(key, now + this.holdMs);
  }

  /** Whether `name` belonged to an account deleted less than `holdMs` ago. */
  isHeld(name: string): boolean {
    const until = this.held.get(name.trim().toLowerCase());
    return until !== undefined && until > this.now();
  }

  serialize(): unknown {
    return Object.fromEntries(this.held);
  }

  hydrate(data: unknown): void {
    this.touch();
    this.held.clear();
    for (const [k, v] of Object.entries((data as Record<string, number> | undefined) ?? {})) {
      if (typeof v === "number") this.held.set(k, v);
    }
  }
}
