import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import {
  initNutrition, logMeal, dailyTotals, createRecipe, recipeTotals, logRecipeAsMeal,
  block, mealBlock, planWeek, rejectSlot, deriveDailyTargets, addUserMeal, listUserMeals, setCurrentBreakfast,
} from "../../app/modules/nutrition/index.ts";
import { MAINS } from "../../app/modules/nutrition/profile.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

describe("slice 7a — logging feeds calories/protein back as readings", () => {
  it("logs meals; daily totals sum across the day", () => {
    logMeal(db, { date: "2026-06-01", name: "Eggs & toast", totals: { kcal: 420, protein_g: 24 } });
    logMeal(db, { date: "2026-06-01", name: "Chicken & rice", totals: { kcal: 620, protein_g: 48 } });
    const t = dailyTotals(db, "2026-06-01");
    assert.equal(t.kcal, 1040); assert.equal(t.protein_g, 72);
  });
});

describe("slice 7b — recipes are first-class & reusable", () => {
  it("computes per-serving totals and logs as a one-tap meal", () => {
    const id = createRecipe(db, { name: "Chicken tenders & rice", cuisine: "American", servings: 4, ingredients: [
      { name: "chicken tenders", kcal: 1200, protein_g: 180 }, { name: "rice", kcal: 800, protein_g: 16 }, { name: "broccoli", kcal: 120, protein_g: 8 },
    ]});
    const tot = recipeTotals(db, id);
    assert.equal(tot.kcal, 530); assert.equal(tot.protein_g, 51);
    logRecipeAsMeal(db, id, "2026-06-02", 1);
    assert.equal(dailyTotals(db, "2026-06-02").kcal, 530);
  });
});

describe("slice 7c — weekly planner", () => {
  it("builds 7 days x 3 meals from approved cuisines with a grocery list", () => {
    const plan = planWeek(db, { weekStart: "2026-06-07", targets: { kcal: 2200, protein: 170 } });
    assert.equal(plan.days.length, 7);
    for (const d of plan.days) assert.equal(d.meals.length, 3);
    assert.ok(plan.grocery.length > 0);
    assert.ok(plan.target_notes[0].includes("2200"));
    // breakfast rotates (more than one distinct breakfast across the week)
    const bfs = new Set(plan.days.map(d => d.meals[0].name));
    assert.ok(bfs.size >= 2);
    // anchor proteins present (low variance / full pack use)
    const mains = plan.days.flatMap(d => [d.meals[1].name, d.meals[2].name]);
    assert.ok(mains.some(n => /chicken/i.test(n)) && mains.some(n => /pork/i.test(n)));
  });

  it("single-slot reject changes only that slot", () => {
    const plan = planWeek(db, { weekStart: "2026-06-07" });
    const before = plan.days[2].meals[2].name;
    const after = rejectSlot(db, plan, 2, "dinner", {});
    assert.notEqual(after.days[2].meals[2].name, before);   // that slot changed
    assert.equal(after.days[0].meals[0].name, plan.days[0].meals[0].name); // others unchanged
  });
});

describe("slice 7d — blocklist (absolute vs not-noticeable)", () => {
  it("ingredient block (absolute) removes every meal containing it", () => {
    block(db, { type: "ingredient", target: "cheese", mode: "absolute" });
    const parm = MAINS.find(m => m.name.includes("parmesan"))!;
    assert.equal(mealBlock(db, parm).blocked, true);
    const plan = planWeek(db, { weekStart: "2026-06-07" });
    assert.ok(!plan.days.some(d => d.meals.some(m => /parmesan/i.test(m.name))));
  });
  it("not_noticeable block spares meals where it's a minor component", () => {
    block(db, { type: "ingredient", target: "carrots", mode: "not_noticeable" });
    const friedRice = MAINS.find(m => m.name === "Pork fried rice")!; // carrots noticeable:false
    assert.equal(mealBlock(db, friedRice).blocked, false);            // spared
  });
  it("meal block removes that named meal", () => {
    block(db, { type: "meal", target: "Pork fried rice" });
    const fr = MAINS.find(m => m.name === "Pork fried rice")!;
    assert.equal(mealBlock(db, fr).blocked, true);
  });
});

describe("slice 7e — health link: labs steer, adjust AND explain", () => {
  it("high LDL drops heavy-cheese dishes and explains why", () => {
    const plan = planWeek(db, { weekStart: "2026-06-07", labSteer: { ldl_high: true } });
    assert.ok(!plan.days.some(d => d.meals.some(m => /parmesan/i.test(m.name)))); // cheese-heavy dropped
    assert.ok(plan.steering_notes.some(n => /LDL/i.test(n)));                      // explained
  });
  it("high sodium adds a tighter-salt explanation", () => {
    const plan = planWeek(db, { weekStart: "2026-06-07", labSteer: { sodium_high: true } });
    assert.ok(plan.steering_notes.some(n => /sodium/i.test(n)));
  });
  it("derives calorie/protein targets from weight/goal/activity", () => {
    const t = deriveDailyTargets({ weightLb: 200, goal: "lose", activity: "moderate" });
    assert.ok(t.kcal > 1500 && t.kcal < 2600);
    assert.equal(t.protein, 160);
  });
});

describe("slice 7f — user-built meals feed the planner", () => {
  it("a user breakfast is used by the planner (and prioritized)", () => {
    addUserMeal(db, { slot: "breakfast", name: "Veggie omelet & toast", kcal: 400, protein_g: 28, ingredients: ["eggs", "bell peppers", "spinach", "bread"] });
    const plan = planWeek(db, { weekStart: "2026-06-07" });
    assert.ok(plan.days.some(d => d.meals[0].name === "Veggie omelet & toast"));
  });
  it("a user main appears in lunch/dinner", () => {
    addUserMeal(db, { slot: "main", name: "Honey garlic chicken & rice", protein: "chicken tenders", kcal: 600, protein_g: 46, ingredients: ["chicken tenders", "rice", "broccoli"] });
    const plan = planWeek(db, { weekStart: "2026-06-07" });
    const mains = plan.days.flatMap(d => [d.meals[1].name, d.meals[2].name]);
    assert.ok(mains.includes("Honey garlic chicken & rice"));
  });
  it("blocking the oatmeal + banana-oat breakfasts leaves the library down to eggs & toast", () => {
    block(db, { type: "meal", target: "Oatmeal with strawberries & peanut butter" });
    block(db, { type: "meal", target: "Banana-oat cookies & eggs" });
    const plan = planWeek(db, { weekStart: "2026-06-07" });
    const bfs = new Set(plan.days.map(d => d.meals[0].name));
    assert.ok(!bfs.has("Oatmeal with strawberries & peanut butter"));
    assert.ok(!bfs.has("Banana-oat cookies & eggs"));
    assert.deepEqual([...bfs], ["Scrambled eggs & toast"]);
  });
  it("snack meals aren't used in the 3-meal plan but are listable", () => {
    addUserMeal(db, { slot: "snack", name: "Banana-oat cookies", kcal: 180, protein_g: 4, ingredients: ["banana", "oats"] });
    const plan = planWeek(db, { weekStart: "2026-06-07" });
    assert.ok(!plan.days.some(d => d.meals.some(m => m.name === "Banana-oat cookies")));
    assert.ok(listUserMeals(db, "snack").some(m => m.name === "Banana-oat cookies"));
  });
});

describe("slice 7g — current breakfast repeats for weeks, then switches", () => {
  it("a pinned current breakfast fills every day; switching changes it", () => {
    addUserMeal(db, { slot: "breakfast", name: "Turkey bacon & egg scramble", kcal: 350, protein_g: 30, ingredients: ["turkey bacon", "eggs"] });
    addUserMeal(db, { slot: "breakfast", name: "Turkey bacon & egg sandwich", kcal: 420, protein_g: 28, ingredients: ["turkey bacon", "eggs", "bread"] });
    setCurrentBreakfast(db, "Turkey bacon & egg scramble");
    let bfs = new Set(planWeek(db, { weekStart: "2026-06-07" }).days.map(d => d.meals[0].name));
    assert.deepEqual([...bfs], ["Turkey bacon & egg scramble"]);
    setCurrentBreakfast(db, "Turkey bacon & egg sandwich");
    bfs = new Set(planWeek(db, { weekStart: "2026-06-07" }).days.map(d => d.meals[0].name));
    assert.deepEqual([...bfs], ["Turkey bacon & egg sandwich"]);
  });
});

describe("slice 7h — cook one protein pack at a time (protein blocks)", () => {
  it("no day mixes chicken and pork; the week is one chicken block then one pork block", () => {
    const plan = planWeek(db, { weekStart: "2026-06-07" });
    const proteinOfDay = plan.days.map(d => {
      const names = [d.meals[1].name, d.meals[2].name].join(" ").toLowerCase();
      const chicken = /chicken/.test(names), pork = /pork/.test(names);
      assert.ok(!(chicken && pork), `day ${d.day} mixes proteins: ${names}`);
      return chicken ? "chicken" : pork ? "pork" : "other";
    });
    const switches = proteinOfDay.filter((p, i) => i > 0 && p !== proteinOfDay[i - 1]).length;
    assert.ok(switches <= 1, `expected one protein switch, got ${switches}: ${proteinOfDay}`);
    assert.equal(proteinOfDay[0], "chicken");
    assert.equal(proteinOfDay[6], "pork");
  });
});
