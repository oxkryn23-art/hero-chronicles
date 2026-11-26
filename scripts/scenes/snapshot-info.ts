/**
 * What a state snapshot holds, in one line - for a restore check
 * (docs/RESTORE.md): compare it with what a server booted on
 * that snapshot reports.
 *
 *   tsx scripts/scenes/snapshot-info.ts <state-*.json.gz | state.json>
 *   -> stores=16 accounts=120
 *
 * Exit 1 when the file does not parse or holds no accounts array: a backup
 * that cannot be read is the thing the check exists to find.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

export function snapshotInfo(raw: Buffer, gzipped: boolean): { stores: number; accounts: number } {
  const doc = JSON.parse((gzipped ? gunzipSync(raw) : raw).toString("utf8")) as Record<string, unknown>;
  // A backup is the combined document (docs/RESTORE.md): `accounts` is the
  // array of account records.
  const accounts = doc.accounts;
  if (!Array.isArray(accounts)) throw new Error("no accounts array in the snapshot");
  return { stores: Object.keys(doc).length, accounts: accounts.length };
}

if (process.argv[1] && /snapshot-info\.ts$/.test(process.argv[1].replace(/\\/g, "/"))) {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: tsx scripts/scenes/snapshot-info.ts <state-*.json.gz | state.json>");
    process.exit(2);
  }
  try {
    const { stores, accounts } = snapshotInfo(readFileSync(file), file.endsWith(".gz"));
    console.log(`stores=${stores} accounts=${accounts}`);
  } catch (err) {
    console.error(`snapshot-info: ${file}: ${(err as Error).message}`);
    process.exit(1);
  }
}
