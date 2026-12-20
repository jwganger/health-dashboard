import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb } from "../../app/shared/db.ts";
import { bootstrap } from "../../app/backend/app.ts";
import { logDraw } from "../../app/modules/bloodwork/index.ts";
import { logMeal } from "../../app/modules/nutrition/index.ts";
import { snapshotDb, restoreDb, verifyDb, backupName } from "../../app/shared/backup.ts";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "hd-bk-")); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe("slice 5 — backup + restore", () => {
  it("snapshots a populated live DB and restores it on a fresh path with matching rows", () => {
    const live = join(dir, "live", "health.db");
    mkdirSync(join(dir, "live"), { recursive: true });
    const db = openDb(live);
    bootstrap(db);
    logDraw(db, { date: "2026-06-01", source: "Quest", markers: [{ key: "ldl", value: 128, ref_low: 0, ref_high: 100 }] });
    logMeal(db, { date: "2026-06-01", name: "Eggs & toast", totals: { kcal: 420, protein_g: 24 } });
    const before = verifyDb(live);
    db.close();

    const backup = join(dir, "onedrive", backupName());
    snapshotDb(live, backup);
    assert.ok(existsSync(backup));

    const fresh = join(dir, "restored", "health.db");   // a fresh machine/path
    const after = restoreDb(backup, fresh);
    assert.deepEqual(after.tables, before.tables);       // every table's row count matches
    assert.ok(after.total >= before.total);
    assert.ok(after.tables["readings"] >= 2);            // the draw marker + meal calories persisted
  });

  it("verify throws on a missing/bad path", () => {
    assert.throws(() => verifyDb(join(dir, "nope.db")));
    assert.throws(() => restoreDb(join(dir, "nope.db"), join(dir, "x.db")));
  });

  it("backup names are timestamped", () => {
    assert.match(backupName(new Date("2026-06-12T07:05:00")), /^health-20260612-0705\.db$/);
  });
});
