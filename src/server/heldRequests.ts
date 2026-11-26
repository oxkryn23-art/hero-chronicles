/**
 * The minigame GETs the server holds until their reveal (index.ts
 * heldChallenge), counted, so one account cannot keep hundreds of them open.
 *
 * Two limits:
 *  - per account AND match, `perMatch` at once. One over it releases the
 *    OLDEST of them at once (it answers "no challenge", the answer a card that
 *    is gone gets) and the new one is held in its place: the newest request is
 *    the page that is still there - a reload, or the minigame card mounted
 *    twice, which asks twice. A
 *    refusal there would cost a real player the minigame.
 *  - per address, `perAddress` at once, over every account: one over it is
 *    refused outright (429). Releasing another account's request is not this
 *    caller's to do.
 * An account can only hold requests for a match it plays (the service checks
 * before anything is held), so the per-account total is `perMatch` times the
 * matches it is in.
 */
export class HeldRequests {
  private readonly byKey = new Map<string, Held[]>();
  private readonly byAddress = new Map<string, number>();

  constructor(private readonly perMatch: number, private readonly perAddress: number) {}

  /** A held request for `key` (account + match) from `address`, or null when the address is at its limit. */
  enter(key: string, address: string): Held | null {
    if ((this.byAddress.get(address) ?? 0) >= this.perAddress) return null;
    const held = new Held(() => this.leave(key, address, held));
    const list = this.byKey.get(key) ?? [];
    list.push(held);
    this.byKey.set(key, list);
    this.byAddress.set(address, (this.byAddress.get(address) ?? 0) + 1);
    while (list.length > this.perMatch) list[0]!.release();
    return held;
  }

  /** How many are held now: for one key, or for one address. */
  count(key: string): number {
    return this.byKey.get(key)?.length ?? 0;
  }
  countAddress(address: string): number {
    return this.byAddress.get(address) ?? 0;
  }

  private leave(key: string, address: string, held: Held): void {
    const list = this.byKey.get(key);
    const at = list ? list.indexOf(held) : -1;
    if (at < 0) return;
    list!.splice(at, 1);
    if (list!.length === 0) this.byKey.delete(key);
    const n = (this.byAddress.get(address) ?? 1) - 1;
    if (n <= 0) this.byAddress.delete(address);
    else this.byAddress.set(address, n);
  }
}

/** One held request: it sleeps until its next look, or until it is released. */
export class Held {
  released = false;
  private wake: (() => void) | null = null;

  constructor(private readonly onRelease: () => void) {}

  /** Wait `ms`, or less if released meanwhile. Resolves true when released. */
  sleep(ms: number): Promise<boolean> {
    if (this.released) return Promise.resolve(true);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wake = null;
        resolve(this.released);
      }, ms);
      this.wake = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve(true);
      };
    });
  }

  /** Stop holding: no longer counted; a sleep in progress ends now. Safe to call twice. */
  release(): void {
    if (this.released) return;
    this.released = true;
    this.onRelease();
    this.wake?.();
  }
}
