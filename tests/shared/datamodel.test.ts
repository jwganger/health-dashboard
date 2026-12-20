import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  openDb, type DB,
  insertDefinition, getDefinition, getDefinitionByKey,
  insertEvent, getEvent,
  insertReading, readingsForEvent, latestReading,
  insertDuration, stopDuration, activeDurations, listDurations,
  insertTarget, listTargets,
} from "../../app/shared/db.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

describe("slice 3 — five core shapes round-trip", () => {
  it("DEFINITION inserts and reads back", () => {
    const id = insertDefinition(db, { key: "ldl", name: "LDL cholesterol", unit: "mg/dL", category: "lipid", default_low: 0, default_high: 100, notes: null });
    assert.equal(getDefinition(db, id)!.name, "LDL cholesterol");
    assert.equal(getDefinitionByKey(db, "ldl")!.id, id);
  });

  it("EVENT groups readings; draw = EVENT, marker = READING", () => {
    const ldl = insertDefinition(db, { key: "ldl", name: "LDL", unit: "mg/dL", category: "lipid", default_low: null, default_high: null, notes: null });
    const hdl = insertDefinition(db, { key: "hdl", name: "HDL", unit: "mg/dL", category: "lipid", default_low: null, default_high: null, notes: null });
    const draw = insertEvent(db, { type: "blood_draw", occurred_at: "2026-06-01", source: "Quest", notes: null });
    insertReading(db, { definition_id: ldl, event_id: draw, value: 128, unit: "mg/dL", measured_at: "2026-06-01", ref_low: 0, ref_high: 100, ref_source: "Quest 2026" });
    insertReading(db, { definition_id: hdl, event_id: draw, value: 55, unit: "mg/dL", measured_at: "2026-06-01", ref_low: 40, ref_high: 60, ref_source: "Quest 2026" });
    assert.equal(getEvent(db, draw)!.type, "blood_draw");
    assert.equal(readingsForEvent(db, draw).length, 2);
  });

  it("CRITICAL: reference range is per-reading, not on the definition", () => {
    const ldl = insertDefinition(db, { key: "ldl", name: "LDL", unit: "mg/dL", category: "lipid", default_low: 0, default_high: 100, notes: null });
    insertReading(db, { definition_id: ldl, event_id: null, value: 130, unit: "mg/dL", measured_at: "2025-01-01", ref_low: 0, ref_high: 100, ref_source: "LabA" });
    insertReading(db, { definition_id: ldl, event_id: null, value: 120, unit: "mg/dL", measured_at: "2026-01-01", ref_low: 0, ref_high: 130, ref_source: "LabB" });
    const last = latestReading(db, ldl)!;
    assert.equal(last.ref_high, 130);
    assert.equal(last.ref_source, "LabB");
    assert.equal(getDefinition(db, ldl)!.default_high, 100); // def default is informational only
  });

  it("DURATION: active vs stopped, never hard-deleted", () => {
    const id = insertDuration(db, { name: "Atorvastatin", kind: "med", dose: "20 mg", start_date: "2026-01-01", end_date: null, notes: null });
    assert.equal(activeDurations(db, "2026-06-01").length, 1);
    stopDuration(db, id, "2026-03-01");
    assert.equal(activeDurations(db, "2026-06-01").length, 0); // off current list
    assert.equal(listDurations(db).length, 1);                 // still in record
    assert.equal(listDurations(db)[0].end_date, "2026-03-01");
  });

  it("TARGET: number + direction across body/lab/habit", () => {
    insertTarget(db, { kind: "body", definition_id: null, label: "Goal weight", target_value: 185, direction: "decrease", range_low: null, range_high: null, start_date: null });
    insertTarget(db, { kind: "lab", definition_id: null, label: "LDL in range", target_value: null, direction: "within_range", range_low: 0, range_high: 100, start_date: null });
    insertTarget(db, { kind: "habit", definition_id: null, label: "Quit smoking", target_value: null, direction: "days_since", range_low: null, range_high: null, start_date: "2026-07-02" });
    const ts = listTargets(db);
    assert.equal(ts.length, 3);
    assert.equal(ts.find(t => t.direction === "days_since")!.start_date, "2026-07-02");
  });
});
