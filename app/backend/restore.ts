// CLI: restore the live DB from a OneDrive backup (latest if no path given).
// Run via scripts/restore.sh. BUILD_SPEC §1.3 / slice 5 / REBUILD_GUIDE §A.
import { join } from "node:path";
import { readdirSync } from "node:fs";
import { restoreDb } from "../shared/backup.ts";

const DATA_DIR = process.env.DATA_DIR ?? "./data/live";
const DB_FILE = process.env.DB_FILE ?? "health.db";
const DEST_DIR = process.env.ONEDRIVE_BACKUP_DIR ?? "./backups";

let backup = process.argv[2];
if (!backup) {
  const files = readdirSync(DEST_DIR).filter(f => f.endsWith(".db")).sort();
  if (files.length === 0) { console.error(`No backups found in ${DEST_DIR}`); process.exit(1); }
  backup = join(DEST_DIR, files[files.length - 1]);
}
const live = join(DATA_DIR, DB_FILE);
const v = restoreDb(backup, live);
console.log(`Restored ${backup} -> ${live} (${v.total} rows across ${Object.keys(v.tables).length} tables)`);
