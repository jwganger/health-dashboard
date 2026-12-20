import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB, insertDefinition, insertReading, getTarget } from "../../app/shared/db.ts";
import { createTarget, evaluateTarget, evaluateAll } from "../../app/modules/goals/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

function weighIns(db: DB, defId: number, series: [string, number][]) {
  for (const [date, v] of series)
    insertReading(db, { definition_id: defId, event_id: null, value: v, unit: "lb", measured_at: date, ref_low: null, ref_high: null, ref_source: "scale" });
}

describe("slice 9 — goals show gap + trajectory", () => {
  it("body weight goal: gap, downward slope = on track, ETA projected", () => {
    const w = insertDefinition(db, { key: "weight", name: "Weight", unit: "lb", category: "body", default_low: null, default_high: null, notes: null });
    weighIns(db, w, [["2026-01-01", 200], ["2026-02-01", 195], ["2026-03-01", 190]]);
    const tid = createTarget(db, { kind: "body", definition_id: w, label: "Goal weight", target_value: 185, direction: "decrease", range_low: null, range_high: null, start_date: null });
    const p = evaluateTarget(db, getTarget(db, tid)!, "2026-03-01");
    assert.equal(p.current, 190);
    assert.equal(p.gap, 5);                 // 5 lb above goal
    assert.ok(p.unit_per_day! < 0);         // losing weight
    assert.equal(p.trend, "toward");
    assert.ok(p.projected_days_to_goal! > 0);
    assert.equal(p.met, false);
  });

  it("lab within-range target: above range = gap, trending down = toward", () => {
    const ldl = insertDefinition(db, { key: "ldl", name: "LDL", unit: "mg/dL", category: "lipid", default_low: 0, default_high: 100, notes: null });
    weighIns(db, ldl, [["2026-01-01", 150], ["2026-03-01", 135], ["2026-06-01", 120]]);
    const tid = createTarget(db, { kind: "lab", definition_id: ldl, label: "LDL in range", target_value: null, direction: "within_range", range_low: 0, range_high: 100, start_date: null });
    const p = evaluateTarget(db, getTarget(db, tid)!, "2026-06-01");
    assert.equal(p.gap, 20);                // 120 - 100
    assert.equal(p.trend, "toward");
    assert.ok(p.projected_days_to_goal! > 0);
  });

  it("met goal reports gap 0 and met=true", () => {
    const w = insertDefinition(db, { key: "weight", name: "Weight", unit: "lb", category: "body", default_low: null, default_high: null, notes: null });
    weighIns(db, w, [["2026-01-01", 188], ["2026-02-01", 184]]);
    const tid = createTarget(db, { kind: "body", definition_id: w, label: "Goal weight", target_value: 185, direction: "decrease", range_low: null, range_high: null, start_date: null });
    const p = evaluateTarget(db, getTarget(db, tid)!, "2026-02-01");
    assert.equal(p.met, true);
    assert.equal(p.projected_days_to_goal, 0);
  });

  it("quit-smoking date is a days-since milestone", () => {
    const tid = createTarget(db, { kind: "habit", definition_id: null, label: "Days smoke-free", target_value: null, direction: "days_since", range_low: null, range_high: null, start_date: "2026-07-02" });
    const t = getTarget(db, tid)!;
    assert.equal(evaluateTarget(db, t, "2026-07-05").days_since, 3);
    assert.equal(evaluateTarget(db, t, "2026-06-20").days_since, 0); // before the date: not started
  });

  it("evaluateAll returns progress for every target", () => {
    createTarget(db, { kind: "habit", definition_id: null, label: "Quit", target_value: null, direction: "days_since", range_low: null, range_high: null, start_date: "2026-07-02" });
    assert.equal(evaluateAll(db, "2026-07-03").length, 1);
  });
});
