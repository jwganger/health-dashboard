import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { morningSummary, calorieStreak } from "../../app/modules/summary/index.ts";
import { ingestWearable } from "../../app/modules/wearable/index.ts";
import { initNutrition, logMeal } from "../../app/modules/nutrition/index.ts";
import { createTarget } from "../../app/modules/goals/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

describe("morning summary", () => {
  it("builds metrics from wearable data and never exposes weight", () => {
    ingestWearable(db, "2026-06-20", { steps: 8000, resting_hr: 58, sleep_hours: 7.6, body_battery: 80 });
    const s = morningSummary(db, "2026-06-20");
    const keys = s.metrics.map(m => m.key);
    assert.ok(keys.includes("sleep") && keys.includes("resting_hr") && keys.includes("steps") && keys.includes("body_battery"));
    // weight stays private — must not appear anywhere on this card
    assert.ok(!keys.includes("weight"));
    assert.ok(!s.metrics.some(m => /weight/i.test(m.label)));
    assert.ok(s.insights.some(i => /Solid 7\.6h/.test(i)));
    assert.ok(s.insights.some(i => /Body Battery 80/.test(i)));
    assert.ok(s.insights.length <= 3);
  });

  it("flags resting HR at a 30-day low vs baseline", () => {
    ingestWearable(db, "2026-06-15", { resting_hr: 60 });
    ingestWearable(db, "2026-06-16", { resting_hr: 61 });
    ingestWearable(db, "2026-06-17", { resting_hr: 59 });
    ingestWearable(db, "2026-06-20", { resting_hr: 55 });
    const s = morningSummary(db, "2026-06-20");
    assert.ok(s.insights.some(i => /30-day low/.test(i)));
  });

  it("counts a calorie-budget streak and breaks it on an over day", () => {
    logMeal(db, { date: "2026-06-18", name: "a", totals: { kcal: 1500, protein_g: 0 } });
    logMeal(db, { date: "2026-06-19", name: "b", totals: { kcal: 1700, protein_g: 0 } });
    logMeal(db, { date: "2026-06-20", name: "c", totals: { kcal: 1600, protein_g: 0 } });
    assert.equal(calorieStreak(db, "2026-06-20"), 3);
    logMeal(db, { date: "2026-06-17", name: "big", totals: { kcal: 2500, protein_g: 0 } }); // over goal
    assert.equal(calorieStreak(db, "2026-06-20"), 3); // streak stops at the over day
  });

  it("surfaces a quit-smoking milestone", () => {
    createTarget(db, { kind: "habit", definition_id: null, label: "Smoke-free", target_value: null, direction: "days_since", range_low: null, range_high: null, start_date: "2026-05-21" });
    const s = morningSummary(db, "2026-06-20"); // exactly 30 days later
    assert.ok(s.metrics.some(m => m.key === "smoke_free" && m.value === "30 days"));
    assert.ok(s.insights.some(i => /30 days smoke-free/.test(i)));
  });
});
