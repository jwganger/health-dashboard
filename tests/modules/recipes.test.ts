import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initNutrition, suggestRecipes, suggestDay, block, addUserMeal, addFavorite } from "../../app/modules/nutrition/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

describe("recipe suggestions (1,800-cal day, full recipes)", () => {
  it("suggests full recipes with measured ingredients + steps, skipping blocked ones", () => {
    const list = suggestRecipes(db, { limit: 20 });
    const tenders = list.find(r => r.name === "Chicken tenders, rice & broccoli");
    assert.ok(tenders, "a core recipe is suggested");
    assert.ok(tenders!.steps.length >= 2, "has cooking steps");
    assert.ok(tenders!.ingredients.some(i => /oz|cup/.test(i)), "ingredients carry measured amounts");
    assert.match(tenders!.note, /1800-cal day/);
    block(db, { type: "meal", target: "Pork fried rice" });
    assert.ok(!suggestRecipes(db, { limit: 20 }).some(r => r.name === "Pork fried rice"));
  });
  it("builds a full day (breakfast + lunch + dinner) near 1,800 cal", () => {
    const day = suggestDay(db);
    assert.equal(day.goal, 1800);
    assert.equal(day.meals.length, 3);
    assert.deepEqual(day.meals.map(m => m.slot), ["breakfast", "lunch", "dinner"]);
    assert.ok(Math.abs(day.totalKcal - 1800) <= 250, `day total ${day.totalKcal} should be near 1800`);
    assert.ok(day.meals[0].steps.length >= 2, "day meals are full recipes with steps");
  });
  it("mixes in your favorites and built meals", () => {
    addFavorite(db, { name: "My tender plate", kcal: 600, protein_g: 40 });
    addUserMeal(db, { slot: "main", name: "My turkey bowl", cuisine: "American", protein: "turkey", kcal: 500, protein_g: 40, ingredients: ["turkey", "rice"] });
    const all = suggestRecipes(db, { limit: 30 });
    assert.ok(all.some(r => r.name === "My tender plate" && r.source === "yours"));
    assert.ok(all.some(r => r.name === "My turkey bowl"));
  });
});
