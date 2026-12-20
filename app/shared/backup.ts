// Backup/restore engine (BUILD_SPEC §1.3 / slice 5). A backup is a CLEAN,
// CONSISTENT copy of the live SQLite file made with VACUUM INTO (safe while the
// app is running). Restore copies a backup onto a fresh path and verifies it.
import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function snapshotDb(srcPath: string, destPath: string): void {
  if (!existsSync(srcPath)) throw new Error(`live DB not found: ${srcPath}`);
  mkdirSync(dirname(destPath), { recursive: true });
  const db = new DatabaseSync(srcPath);
  try { db.exec(`VACUUM INTO '${destPath.replace(/'/g, "''")}'`); } finally { db.close(); }
}

export interface VerifyResult { ok: boolean; tables: Record<string, number>; total: number }
export function verifyDb(path: string): VerifyResult {
  if (!existsSync(path)) throw new Error(`db not found: ${path}`);
  const db = new DatabaseSync(path);
  try {
    const names = (db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).all() as { name: string }[]).map(t => t.name);
    const tables: Record<string, number> = {}; let total = 0;
    for (const t of names) { const c = (db.prepare(`SELECT COUNT(*) AS c FROM "${t}"`).get() as { c: number }).c; tables[t] = c; total += c; }
    return { ok: true, tables, total };
  } finally { db.close(); }
}

// Restore a backup to the live path (on a fresh machine or path) and verify it.
export function restoreDb(backupPath: string, livePath: string): VerifyResult {
  if (!existsSync(backupPath)) throw new Error(`backup not found: ${backupPath}`);
  mkdirSync(dirname(livePath), { recursive: true });
  copyFileSync(backupPath, livePath);
  return verifyDb(livePath);
}

export function backupName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `health-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.db`;
}
