import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { ingestWearable, wearableLatest } from "../../app/modules/wearable/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

describe("wearable ingest + current values", () => {
  it("ingests Garmin metrics and reports them as current", () => {
    const n = ingestWearable(db, "2026-06-20", { steps: 5000, resting_hr: 58, sleep_hours: 7.2 });
    assert.equal(n, 3);
    const w = wearableLatest(db);
    assert.equal(w.connected, true);
    assert.ok(w.updated);
    assert.equal(w.metrics.find(m => m.key === "steps")?.value, 5000);
    assert.equal(w.metrics.find(m => m.key === "resting_hr")?.unit, "bpm");
  });
  it("latest reflects the newest reading (steps climbing through the day)", () => {
    ingestWearable(db, "2026-06-20", { steps: 5000 });
    ingestWearable(db, "2026-06-20", { steps: 8200 });
    assert.equal(wearableLatest(db).metrics.find(m => m.key === "steps")?.value, 8200);
  });
  it("no data => not connected", () => {
    assert.equal(wearableLatest(db).connected, false);
  });
});
