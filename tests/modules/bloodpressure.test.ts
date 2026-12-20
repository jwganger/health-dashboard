import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { category, addReading, recent, average, summary } from "../../app/modules/bloodpressure/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

describe("BP categories (AHA, worse-of-the-two)", () => {
  it("classifies each band", () => {
    assert.equal(category(115, 75).level, "normal");
    assert.equal(category(123, 78).level, "elevated");   // systolic 120-129, diastolic <80
    assert.equal(category(118, 82).level, "stage1");     // diastolic drives it
    assert.equal(category(135, 75).level, "stage1");
    assert.equal(category(145, 85).level, "stage2");
    assert.equal(category(120, 95).level, "stage2");     // diastolic drives it
    assert.equal(category(185, 100).level, "crisis");
  });
});

describe("BP logging, 7-day average, summary", () => {
  it("auto-tags AM/PM from the time and stores the reading", () => {
    addReading(db, { systolic: 124, diastolic: 80, pulse: 66, measured_at: "2026-06-20T07:30:00" });
    addReading(db, { systolic: 134, diastolic: 86, measured_at: "2026-06-20T21:00:00" });
    const list = recent(db);
    assert.equal(list.length, 2);
    assert.equal(list.find(r => r.systolic === 124)!.period, "am");
    assert.equal(list.find(r => r.systolic === 134)!.period, "pm");
  });

  it("averages only the trailing 7 days and rounds", () => {
    const asOf = "2026-06-20T12:00:00";
    addReading(db, { systolic: 130, diastolic: 80, measured_at: "2026-06-19T08:00:00" });
    addReading(db, { systolic: 140, diastolic: 90, measured_at: "2026-06-18T08:00:00" });
    addReading(db, { systolic: 200, diastolic: 120, measured_at: "2026-06-01T08:00:00" }); // >7 days out, excluded
    const a = average(db, 7, asOf)!;
    assert.equal(a.count, 2);
    assert.equal(a.systolic, 135); // (130+140)/2
    assert.equal(a.diastolic, 85);
  });

  it("summary returns latest + categorized 7-day average", () => {
    addReading(db, { systolic: 145, diastolic: 92, measured_at: "2026-06-20T08:00:00" });
    const s = summary(db, "2026-06-20T12:00:00");
    assert.equal(s.latest!.systolic, 145);
    assert.equal(s.latestCategory!.level, "stage2");
    assert.equal(s.avg7Category!.level, "stage2");
  });

  it("returns null average when there are no recent readings", () => {
    assert.equal(average(db, 7, "2026-06-20T12:00:00"), null);
    assert.equal(summary(db).avg7, null);
  });
});
