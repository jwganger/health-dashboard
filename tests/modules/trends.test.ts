import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initNutrition, logMeal } from "../../app/modules/nutrition/index.ts";
import { setWeight } from "../../app/modules/goals/index.ts";
import { ingestWearable } from "../../app/modules/wearable/index.ts";
import { trends } from "../../app/modules/trends/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

describe("trends — daily series", () => {
  it("weight uses the latest reading per day", () => {
    setWeight(db, 240, "2026-06-18");
    setWeight(db, 279, "2026-06-19");
    setWeight(db, 238.5, "2026-06-19"); // same-day re-weigh -> newest wins
    const t = trends(db, 365);
    assert.equal(t.weight.length, 2);
    assert.equal(t.weight[t.weight.length - 1].value, 238.5);
  });
  it("steps takes the day's max (end-of-day total)", () => {
    ingestWearable(db, "2026-06-19", { steps: 3000 });
    ingestWearable(db, "2026-06-19", { steps: 9000 });
    const t = trends(db, 365);
    assert.equal(t.steps[t.steps.length - 1].value, 9000);
  });
  it("calories_in sums the day's logged meals", () => {
    logMeal(db, { date: "2026-06-19", name: "a", totals: { kcal: 500, protein_g: 0 } });
    logMeal(db, { date: "2026-06-19", name: "b", totals: { kcal: 700, protein_g: 0 } });
    const t = trends(db, 365);
    assert.equal(t.calories_in[t.calories_in.length - 1].value, 1200);
  });
});
