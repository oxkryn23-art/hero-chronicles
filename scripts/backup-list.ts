/**
 * `npm run backup:list` — what backups exist, without needing the server.
 *
 * Deliberately read-only and deliberately standalone. Restore happens when the
 * server is broken or wrong, so anything that needs the server running is the
 * wrong tool for the moment it is needed. Restoring itself is a documented
 * file copy, not a command here — see docs/RESTORE.md — because overwriting
 * live state is a destructive operation and belongs with the dangerous admin
 * actions that are waiting on an audit log, not in a listing script.
 */
import { join } from "node:path";
import { BACKUP_DIR, SnapshotBackups } from "../src/server/backup";
import { DATA_DIR } from "../src/server/persistence";

const backups = new SnapshotBackups({
  sourceFile: join(DATA_DIR, "state-stores"), // listing only — never read here
  dir: BACKUP_DIR,
});

const files = backups.list();
console.log(`backups in ${BACKUP_DIR}`);
if (files.length === 0) {
  console.log("  (none)");
  console.log("\nIf you expected some: the server writes one on boot and hourly.");
  console.log("Check GET /api/admin/backups for the last error.");
  process.exit(0);
}

let total = 0;
for (const f of [...files].reverse()) {
  total += f.bytes;
  const when = new Date(f.at).toISOString().replace("T", " ").replace(".000Z", "Z");
  console.log(`  ${when}  ${(f.bytes / 1_048_576).toFixed(2).padStart(8)} MB  ${f.name}`);
}
const word = files.length === 1 ? "copy" : "copies";
console.log(`\n${files.length} ${word}, ${(total / 1_048_576).toFixed(1)} MB total (newest last).`);
console.log("To restore one, see docs/RESTORE.md.");
