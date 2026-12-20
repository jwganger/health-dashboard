import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initNutrition, logMeal } from "../../app/modules/nutrition/index.ts";
import { setCalorieGoal, mondayOf, cheatStatus } from "../../app/modules/nutrition/calories.ts";

const ADD = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); setCalorieGoal(db, 1800); });

describe("cheat day — earned simply means you can eat more than 1800 today", () => {
  it("nothing banked: not earned (you can only eat the goal)", () => {
    const s = cheatStatus(db, mondayOf("2026-06-08"));
    assert.equal(s.allowanceToday, 1800);
    assert.equal(s.extraOverGoal, 0);
    assert.equal(s.earned, false);
    assert.match(s.message, /Not earned/);
  });

  it("banking any deficit earns a cheat day, sized to what you banked", () => {
    const mon = mondayOf("2026-06-08");
    logMeal(db, { date: mon, name: "under", totals: { kcal: 1500, protein_g: 0 } }); // banked 300
    const tue = cheatStatus(db, ADD(mon, 1));
    assert.equal(tue.bankedSoFar, 300);
    assert.equal(tue.allowanceToday, 2100);   // 1800 + 300
    assert.equal(tue.extraOverGoal, 300);
    assert.equal(tue.earned, true);            // more than 1800 -> earned
    assert.match(tue.message, /earned/i);
  });

  it("unlogged earlier days don't bank a cheat day (only logged days count)", () => {
    const mon = mondayOf("2026-06-08");
    const thu = cheatStatus(db, ADD(mon, 3)); // nothing logged all week
    assert.equal(thu.bankedSoFar, 0);
    assert.equal(thu.allowanceToday, 1800);
    assert.equal(thu.earned, false);
  });

  it("being over for the week is not earned; reports how much to recover", () => {
    const mon = mondayOf("2026-06-08");
    logMeal(db, { date: mon, name: "over", totals: { kcal: 2300, protein_g: 0 } }); // +500 over
    const tue = cheatStatus(db, ADD(mon, 1));
    assert.equal(tue.bankedSoFar, -500);
    assert.equal(tue.allowanceToday, 1300);
    assert.equal(tue.earned, false);
    assert.equal(tue.needToEven, 500);
    assert.match(tue.message, /over this week/);
  });
});
