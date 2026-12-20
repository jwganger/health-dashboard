// CLI: nightly backup. Snapshots the live DB into the OneDrive backup folder.
// Run via scripts/backup.sh (loads config/.env). BUILD_SPEC §1.3 / slice 5.
import { join } from "node:path";
import { snapshotDb, verifyDb, backupName } from "../shared/backup.ts";

const DATA_DIR = process.env.DATA_DIR ?? "./data/live";
const DB_FILE = process.env.DB_FILE ?? "health.db";
const DEST_DIR = process.env.ONEDRIVE_BACKUP_DIR ?? "./backups";

const live = join(DATA_DIR, DB_FILE);
const dest = join(DEST_DIR, backupName());
snapshotDb(live, dest);
const v = verifyDb(dest);
console.log(`Backup OK -> ${dest} (${v.total} rows across ${Object.keys(v.tables).length} tables)`);
