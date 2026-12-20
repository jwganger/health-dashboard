import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initNutrition, logMeal } from "../../app/modules/nutrition/index.ts";
import { setWeight } from "../../app/modules/goals/index.ts";
import { ingestWearable } from "../../app/modules/wearable/index.ts";
import { weeklyCheckin } from "../../app/modules/weekly/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

// asOf 2026-07-15 => this week 07-09..07-15, prior week 07-02..07-08
describe("weekly check-in", () => {
  it("compares this week with the one before", () => {
    setWeight(db, 245, "2026-07-03"); setWeight(db, 245, "2026-07-06"); // prior week
    setWeight(db, 240, "2026-07-10"); setWeight(db, 240, "2026-07-14"); // this week
    for (const d of ["2026-07-03", "2026-07-06"]) logMeal(db, { date: d, name: "x", totals: { kcal: 2000, protein_g: 0 } });
    for (const d of ["2026-07-10", "2026-07-11", "2026-07-13", "2026-07-14"]) logMeal(db, { date: d, name: "x", totals: { kcal: 1500, protein_g: 0 } });
    ingestWearable(db, "2026-07-04", { steps: 6000 });
    ingestWearable(db, "2026-07-12", { steps: 8000 });

    const w = weeklyCheckin(db, "2026-07-15");
    assert.equal(w.from, "2026-07-09"); assert.equal(w.to, "2026-07-15");
    assert.equal(w.weightAvg.thisWeek, 240);
    assert.equal(w.weightAvg.lastWeek, 245);
    assert.equal(w.weightAvg.delta, -5);
    assert.equal(w.intakeAvg.thisWeek, 1500);
    assert.equal(w.intakeAvg.delta, -500);
    assert.equal(w.stepsAvg.thisWeek, 8000);
    assert.equal(w.stepsAvg.delta, 2000);
    assert.equal(w.daysLogged, 4);
    assert.ok(w.notes.some(n => /Down 5 lb/.test(n)));
    assert.ok(w.notes.some(n => /Logged food on 4 of 7 days/.test(n)));
  });

  it("handles an empty week without blowing up", () => {
    const w = weeklyCheckin(db, "2026-07-15");
    assert.equal(w.weightAvg.thisWeek, null);
    assert.equal(w.daysLogged, 0);
    assert.ok(w.notes.some(n => /Logged food on 0 of 7 days/.test(n)));
  });

  it("nudges when logging is sparse", () => {
    logMeal(db, { date: "2026-07-14", name: "x", totals: { kcal: 1500, protein_g: 0 } });
    const w = weeklyCheckin(db, "2026-07-15");
    assert.ok(w.notes.some(n => /more reliable/i.test(n)));
  });
});
