import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { logDraw, getDraw, markerHistory } from "../../app/modules/bloodwork/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

const ldl = (value: number) => ({ key: "ldl", name: "LDL", unit: "mg/dL", value, ref_low: 0, ref_high: 100 });

describe("bloodwork marker history + since-last delta", () => {
  it("computes delta vs the immediately previous draw", () => {
    const d1 = logDraw(db, { date: "2026-03-01", source: "Quest", markers: [ldl(136)] });
    const d2 = logDraw(db, { date: "2026-06-01", source: "Quest", markers: [ldl(118)] });
    const m2 = getDraw(db, d2)!.markers.find(m => m.key === "ldl")!;
    assert.equal(m2.value, 118);
    assert.equal(m2.prev_value, 136);
    assert.equal(m2.delta, -18);   // dropped 18 since March
    assert.equal(m2.flag, "high"); // still over 100
    // the first draw has nothing before it
    const m1 = getDraw(db, d1)!.markers.find(m => m.key === "ldl")!;
    assert.equal(m1.prev_value, null);
    assert.equal(m1.delta, null);
  });

  it("returns the full history oldest→newest with per-point flags", () => {
    logDraw(db, { date: "2026-03-01", source: "Quest", markers: [ldl(136)] });
    logDraw(db, { date: "2026-06-01", source: "Quest", markers: [ldl(95)] }); // now in range
    const h = markerHistory(db, "ldl")!;
    assert.equal(h.name, "LDL");
    assert.equal(h.points.length, 2);
    assert.deepEqual(h.points.map(p => p.date), ["2026-03-01", "2026-06-01"]);
    assert.equal(h.points[0].flag, "high");
    assert.equal(h.points[1].flag, "in_range");
  });

  it("returns undefined for an unknown marker", () => {
    assert.equal(markerHistory(db, "not_a_marker"), undefined);
  });
});
