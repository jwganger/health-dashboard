import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initNutrition, logMeal, diaryForDay, deleteMealEntry } from "../../app/modules/nutrition/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

describe("food diary — log into sections, list with macros, delete", () => {
  it("logs entries with a meal section and lists them grouped with macros", () => {
    logMeal(db, { date: "2026-06-19", name: "Eggs", category: "breakfast", totals: { kcal: 200, protein_g: 14, carbs_g: 2, fat_g: 14 } });
    logMeal(db, { date: "2026-06-19", name: "Chicken & rice", category: "lunch", totals: { kcal: 600, protein_g: 45, carbs_g: 60, fat_g: 12 } });
    const diary = diaryForDay(db, "2026-06-19");
    assert.equal(diary.length, 2);
    const bf = diary.find(e => e.category === "breakfast")!;
    assert.equal(bf.name, "Eggs"); assert.equal(bf.kcal, 200); assert.equal(bf.protein_g, 14); assert.equal(bf.fat_g, 14);
    assert.ok(diary.some(e => e.category === "lunch"));
  });
  it("removes a mis-logged diary entry", () => {
    const id = logMeal(db, { date: "2026-06-19", name: "Soda", category: "snack", totals: { kcal: 150, protein_g: 0 } });
    assert.equal(diaryForDay(db, "2026-06-19").length, 1);
    deleteMealEntry(db, id);
    assert.equal(diaryForDay(db, "2026-06-19").length, 0);
  });
  it("defaults a missing section to 'other'", () => {
    logMeal(db, { date: "2026-06-19", name: "Mystery snack", totals: { kcal: 100, protein_g: 0 } });
    assert.equal(diaryForDay(db, "2026-06-19")[0].category, "other");
  });
});
