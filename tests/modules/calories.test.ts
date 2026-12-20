import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initNutrition, logMeal } from "../../app/modules/nutrition/index.ts";
import { setCalorieGoal, getCalorieGoal, mondayOf, adjustedTarget, daySummary, weekSummary } from "../../app/modules/nutrition/calories.ts";

const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); setCalorieGoal(db, 1800); });

describe("calorie budget — 1800/day, Monday weeks, spread over/under", () => {
  it("goal defaults to 1800 and is settable", () => {
    assert.equal(getCalorieGoal(openDb(":memory:")), 1800);
    assert.equal(getCalorieGoal(db), 1800);
    setCalorieGoal(db, 2000); assert.equal(getCalorieGoal(db), 2000);
  });

  it("weeks start on Monday", () => {
    const m = mondayOf("2026-06-10");
    assert.equal(new Date(m + "T00:00:00Z").getUTCDay(), 1); // Monday
  });

  it("going over on a day spreads the surplus across the rest of the week", () => {
    const mon = mondayOf("2026-06-10");
    assert.equal(adjustedTarget(db, mon), 1800);              // Monday: full daily goal
    logMeal(db, { date: mon, name: "Big day", totals: { kcal: 2000, protein_g: 0 } }); // +200 over
    // Tuesday target drops: (12600 - 2000) / 6 = 1766.67 -> 1767
    assert.equal(adjustedTarget(db, addDays(mon, 1)), 1767);
  });

  it("going under raises the remaining days", () => {
    const mon = mondayOf("2026-06-10");
    logMeal(db, { date: mon, name: "Light day", totals: { kcal: 1500, protein_g: 0 } }); // 300 under
    assert.equal(adjustedTarget(db, addDays(mon, 1)), 1850);  // (12600-1500)/6 = 1850
  });

  it("day summary shows what you ate, the total, and that day's target", () => {
    const mon = mondayOf("2026-06-10");
    logMeal(db, { date: mon, name: "Turkey bacon & egg scramble", totals: { kcal: 350, protein_g: 30 } });
    logMeal(db, { date: mon, name: "Chicken tenders, rice & broccoli", totals: { kcal: 620, protein_g: 48 } });
    const ds = daySummary(db, mon);
    assert.equal(ds.total, 970);
    assert.equal(ds.target, 1800);
    assert.equal(ds.delta, -830);
    assert.deepEqual(ds.meals.map(m => m.name), ["Turkey bacon & egg scramble", "Chicken tenders, rice & broccoli"]);
  });

  it("skipped (unlogged) earlier days do NOT inflate today's budget", () => {
    const mon = mondayOf("2026-06-10");
    // nothing logged Mon–Wed; Thursday should still be the flat goal, not a ballooned number
    assert.equal(adjustedTarget(db, addDays(mon, 3)), 1800);
    // log a light Monday (300 under), still skip Tue/Wed -> only Monday banks
    logMeal(db, { date: mon, name: "light", totals: { kcal: 1500, protein_g: 0 } });
    assert.equal(adjustedTarget(db, addDays(mon, 3)), 1875); // 1800 + 300/4 remaining days
  });

  it("week summary: budget 12600, per-day targets adjust, look up any week", () => {
    const mon = mondayOf("2026-06-10");
    logMeal(db, { date: mon, name: "Day 1", totals: { kcal: 2000, protein_g: 0 } });
    logMeal(db, { date: addDays(mon, 1), name: "Day 2", totals: { kcal: 1700, protein_g: 0 } });
    const ws = weekSummary(db, addDays(mon, 3)); // ask mid-week, still resolves to this Monday
    assert.equal(ws.weekStart, mon);
    assert.equal(ws.budget, 12600);
    assert.equal(ws.days[0].consumed, 2000);
    assert.equal(ws.days[0].target, 1800);
    assert.equal(ws.days[1].target, 1767);   // after Monday's overage
    assert.equal(ws.weekTotal, 3700);
    assert.equal(ws.remaining, 12600 - 3700);
  });
});
