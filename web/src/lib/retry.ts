/**
 * Try `load` again after each of `waits` (ms) when it throws and `retryIf`
 * says the error is worth another try, then give up with the last error. For
 * a load a dropped connection can fail and a later try can win: a scene's
 * dynamic import (summon/SummonRitualHost.svelte), a GET to the server
 * (api.ts). Never for a request that changes something on the server and
 * carries no request id of its own - a retry could do it twice.
 */
export async function withRetry<T>(
  load: () => Promise<T>,
  opts: {
    waits?: readonly number[];
    retryIf?: (e: unknown) => boolean;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<T> {
  const waits = opts.waits ?? [1000, 2000, 4000];
  const retryIf = opts.retryIf ?? (() => true);
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  for (let i = 0; ; i++) {
    try {
      return await load();
    } catch (e) {
      if (i >= waits.length || !retryIf(e)) throw e;
      await sleep(waits[i]!);
    }
  }
}
