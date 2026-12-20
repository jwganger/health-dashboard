import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initNutrition, addFavorite, listFavorites, deleteFavorite } from "../../app/modules/nutrition/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

describe("favorites — save dishes/foods for one-tap logging", () => {
  it("adds, lists (rounded), and deletes a favorite", () => {
    const id = addFavorite(db, { name: "Tender plate", kcal: 612.4, protein_g: 40.2, carbs_g: 55.9, fat_g: 22.1 });
    const list = listFavorites(db);
    assert.equal(list.length, 1);
    assert.equal(list[0].name, "Tender plate");
    assert.equal(list[0].kcal, 612);      // stored rounded
    assert.equal(list[0].protein_g, 40);
    assert.equal(list[0].carbs_g, 56);
    deleteFavorite(db, id);
    assert.equal(listFavorites(db).length, 0);
  });
  it("a saved favorite is a single food OR a combined dish — both just store totals", () => {
    addFavorite(db, { name: "Greek yogurt", kcal: 150, protein_g: 15 });            // single food
    addFavorite(db, { name: "Tenders + fries", kcal: 900, protein_g: 50, carbs_g: 80, fat_g: 40 }); // dish
    assert.equal(listFavorites(db).length, 2);
  });
});
