#!/usr/bin/env node
// Fresh-start helper: makes a full, consistent backup of the live database, then
// removes ONLY your weigh-ins and your logged meals/calories. Everything else
// (goal weight, height/age/sex, bloodwork, blood pressure, meds & supplements,
// body composition, progress photos, smoke-free tracking) is kept untouched.
//
// Run on the Pi from the repo root:
//     node scripts/reset_entries.mjs
// then restart the dashboard:
//     sudo systemctl restart health-dashboard
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

function envVal(txt, key) { const m = new RegExp(`^${key}=(.*)$`, "m").exec(txt); return m ? m[1].trim() : null; }

const root = process.cwd();
let dataDir = process.env.DATA_DIR, dbFile = process.env.DB_FILE;
const envPath = join(root, "config", ".env");
if ((!dataDir || !dbFile) && existsSync(envPath)) {
  const txt = readFileSync(envPath, "utf8");
  dataDir = dataDir || envVal(txt, "DATA_DIR");
  dbFile = dbFile || envVal(txt, "DB_FILE");
}
dataDir = dataDir || join(root, "data", "live");
dbFile = dbFile || "health.db";
const dbPath = join(dataDir, dbFile);
if (!existsSync(dbPath)) { console.error("Could not find the database at:", dbPath); process.exit(1); }

// 1) consistent single-file backup via VACUUM INTO (captures WAL too)
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const backupDir = join(dataDir, "backups");
if (!existsSync(backupDir)) mkdirSync(backupDir, { recursive: true });
const backupPath = join(backupDir, `before-reset-${stamp}.db`);

const db = new DatabaseSync(dbPath);
db.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}'`);
console.log("Backup written to:", backupPath);

// 2) remove ONLY weigh-ins and logged meals
const weights = db.prepare(`DELETE FROM readings WHERE definition_id IN (SELECT id FROM definitions WHERE key='weight')`).run();
const mealRows = db.prepare(`DELETE FROM readings WHERE event_id IN (SELECT id FROM events WHERE type='meal')`).run();
const meals = db.prepare(`DELETE FROM events WHERE type='meal'`).run();
db.close();

console.log(`Removed: ${weights.changes} weigh-ins, ${meals.changes} logged meals (${mealRows.changes} food entries).`);
console.log("Kept: goal weight, height/age/sex, bloodwork, blood pressure, meds, body composition, photos, smoke-free.");
console.log("Next: sudo systemctl restart health-dashboard");
