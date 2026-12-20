// Faster food logging (2026-09-24). The owner: "entering meals doesn't work as
// well as it does on MyFitnessPal." These cover the three missing habits —
// recent foods, copy yesterday, and fixing an amount after logging — plus the
// label serving size coming through from the food databases.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initNutrition, logMeal, recentFoods, copyMeals, updateMealEntry, diaryForDay } from "../../app/modules/nutrition/index.ts";
import { normalizeOFF, normalizeUSDA } from "../../app/modules/nutrition/foods.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

const scramble = { kcal: 420, protein_g: 34, carbs_g: 6, fat_g: 28, fiber_g: 1, sugar_g: 2, sodium_mg: 900 };

describe("recent foods", () => {
  it("puts what you eat most at the top, with its last-logged totals", () => {
    for (const d of ["2026-09-20", "2026-09-21", "2026-09-22"])
      logMeal(db, { date: d, name: "Turkey bacon & egg scramble", category: "breakfast", totals: scramble });
    logMeal(db, { date: "2026-09-22", name: "Chicken Philly", category: "lunch", totals: { kcal: 578, protein_g: 40 } });
    const r = recentFoods(db, 10, 60, "2026-09-23");
    assert.equal(r[0].name, "Turkey bacon & egg scramble");
    assert.equal(r[0].times, 3);
    assert.equal(r[0].kcal, 420);
    assert.equal(r[0].sodium_mg, 900, "keeps the full nutrition, not just calories");
    assert.equal(r[1].name, "Chicken Philly");
  });

  it("treats the same food typed with different capitals as one", () => {
    logMeal(db, { date: "2026-09-21", name: "Greek Yogurt", totals: { kcal: 100, protein_g: 17 } });
    logMeal(db, { date: "2026-09-22", name: "greek yogurt", totals: { kcal: 100, protein_g: 17 } });
    assert.equal(recentFoods(db, 10, 60, "2026-09-23").length, 1);
  });
});

describe("copy from yesterday", () => {
  it("copies just the breakfast section to today", () => {
    logMeal(db, { date: "2026-09-22", name: "Turkey bacon & egg scramble", category: "breakfast", totals: scramble });
    logMeal(db, { date: "2026-09-22", name: "Chicken Philly", category: "lunch", totals: { kcal: 578, protein_g: 40 } });
    assert.equal(copyMeals(db, "2026-09-22", "2026-09-23", "breakfast"), 1);
    const today = diaryForDay(db, "2026-09-23");
    assert.equal(today.length, 1);
    assert.equal(today[0].name, "Turkey bacon & egg scramble");
    assert.equal(today[0].kcal, 420);
  });

  it("copies a whole day when no section is given", () => {
    logMeal(db, { date: "2026-09-22", name: "A", category: "breakfast", totals: { kcal: 100, protein_g: 1 } });
    logMeal(db, { date: "2026-09-22", name: "B", category: "dinner", totals: { kcal: 200, protein_g: 2 } });
    assert.equal(copyMeals(db, "2026-09-22", "2026-09-23"), 2);
  });

  it("returns 0 when there's nothing to copy, rather than failing", () => {
    assert.equal(copyMeals(db, "2026-09-22", "2026-09-23", "breakfast"), 0);
  });
});

describe("fixing an entry after logging", () => {
  it("scales every nutrient when you had more or less than logged", () => {
    const id = logMeal(db, { date: "2026-09-23", name: "Rice", category: "dinner", totals: { kcal: 200, protein_g: 4, carbs_g: 44, fat_g: 0 } });
    const r = updateMealEntry(db, id, { scale: 1.5 })!;
    assert.equal(r.kcal, 300);
    assert.equal(r.carbs_g, 66);
  });

  it("can replace totals, rename, or move to another meal", () => {
    const id = logMeal(db, { date: "2026-09-23", name: "Snack", category: "snack", totals: { kcal: 150, protein_g: 3 } });
    const r = updateMealEntry(db, id, { name: "Apple", category: "lunch", totals: { kcal: 95, fiber_g: 4 } })!;
    assert.equal(r.name, "Apple");
    assert.equal(r.category, "lunch");
    assert.equal(r.kcal, 95);
    assert.equal(r.fiber_g, 4, "adds a nutrient that wasn't logged before");
  });

  it("returns nothing for an entry that doesn't exist", () => {
    assert.equal(updateMealEntry(db, 9999, { scale: 2 }), undefined);
  });
});

describe("label serving sizes come through from the food databases", () => {
  it("reads the Open Food Facts serving", () => {
    const f = normalizeOFF({ product_name: "Peanut Butter", serving_size: "2 tbsp (32 g)", serving_quantity: 32,
      nutriments: { "energy-kcal_100g": 588 } });
    assert.equal(f.servingLabel, "2 tbsp");
    assert.equal(f.servingGrams, 32);
  });

  it("reads the USDA branded serving", () => {
    const f = normalizeUSDA({ description: "Protein Bar", servingSize: 60, servingSizeUnit: "g",
      householdServingFullText: "1 bar", foodNutrients: [{ nutrientName: "Energy", unitName: "KCAL", value: 350 }] });
    assert.equal(f.servingLabel, "1 bar");
    assert.equal(f.servingGrams, 60);
  });

  it("leaves it out rather than guessing when the unit isn't grams", () => {
    const f = normalizeUSDA({ description: "Soda", servingSize: 12, servingSizeUnit: "oz", foodNutrients: [] });
    assert.equal(f.servingGrams, undefined);
  });
});
