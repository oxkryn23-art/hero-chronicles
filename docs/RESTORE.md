# Restoring the game state from a backup

The server keeps its whole state in `DATA_DIR` (default `.data/`): one JSON file
per store under `state-stores/`, written every few seconds. On every boot, and on
a timer, it also writes a gzipped copy of the full snapshot to `BACKUP_DIR`
(default `<DATA_DIR>/../state-backups`), keeping a rotation of generations.

If the snapshot on disk cannot be loaded (corrupt JSON, a half-written file), the
server refuses to start and prints where the backups are. To restore:

1. Stop the server.
2. List the backups: `npm run backup:list`.
3. Unpack the one you want into `DATA_DIR` as the single-file snapshot:

   ```bash
   gunzip -c <BACKUP_DIR>/state-<time>-<hash>.json.gz > <DATA_DIR>/state.json
   ```

4. Remove the per-store directory beside it (`<DATA_DIR>/state-stores/`), so the
   next boot migrates the restored `state.json` into per-store files.
5. Start the server again.

Replays are not part of the snapshot (they live in per-account files under
`DATA_DIR/replays/`), so a restored backup keeps whatever replays are on disk.
