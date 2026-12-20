import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initNutrition, logMeal, dailyMacros, getMacroGoals, setMacroGoals, macroSummary } from "../../app/modules/nutrition/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

describe("macros — calories + protein/carbs/fat with goals", () => {
  it("logs full macros and sums them for the day", () => {
    logMeal(db, { date: "2026-06-08", name: "Eggs & toast", totals: { kcal: 420, protein_g: 24, carbs_g: 30, fat_g: 22, sodium_mg: 600 } });
    logMeal(db, { date: "2026-06-08", name: "Chicken & rice", totals: { kcal: 620, protein_g: 48, carbs_g: 70, fat_g: 12, sodium_mg: 400 } });
    const m = dailyMacros(db, "2026-06-08");
    assert.deepEqual(m, { kcal: 1040, protein_g: 72, carbs_g: 100, fat_g: 34, sodium_mg: 1000 });
  });
  it("has default macro goals, settable, with remaining computed", () => {
    assert.deepEqual(getMacroGoals(db), { protein: 150, carbs: 160, fat: 60 });
    setMacroGoals(db, { protein: 170 });
    assert.equal(getMacroGoals(db).protein, 170);
    logMeal(db, { date: "2026-06-08", name: "x", totals: { kcal: 500, protein_g: 50, carbs_g: 40, fat_g: 20 } });
    const s = macroSummary(db, "2026-06-08");
    assert.equal(s.remaining.protein, 120); // 170 - 50
    assert.equal(s.remaining.carbs, 120);   // 160 - 40
    assert.equal(s.remaining.fat, 40);      // 60 - 20
  });
});
