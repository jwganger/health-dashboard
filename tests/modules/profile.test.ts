import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initNutrition, planWeek, addUserMeal, getActiveProfile, setActiveProfile } from "../../app/modules/nutrition/index.ts";
import { OWNER_PROFILE, profileFromConfig } from "../../app/modules/nutrition/profile.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

describe("per-person profile — config/profile.json drives the planner (reuse boundary)", () => {
  it("falls back to OWNER_PROFILE when no active profile is set (owner's Pi today)", () => {
    assert.deepEqual(getActiveProfile(db), OWNER_PROFILE);
  });

  it("profileFromConfig maps the worksheet shape; missing pieces fall back to the default", () => {
    const p = profileFromConfig({
      cuisineProfile: { yes: ["Mexican"], lightOnly: [], no: ["Italian"] },
      plannerSettings: { anchorProteins: ["chicken tenders"], mealsPerDay: 3, cookDaysPerWeek: 2 },
    })!;
    assert.deepEqual(p.cuisines.yes, ["Mexican"]);
    assert.deepEqual(p.cuisines.no, ["Italian"]);
    assert.deepEqual(p.anchorProteins, ["chicken tenders"]);
    // a partial config (no plannerSettings) keeps the default anchors
    const partial = profileFromConfig({ cuisineProfile: { yes: ["Greek"] } })!;
    assert.deepEqual(partial.anchorProteins, OWNER_PROFILE.anchorProteins);
    assert.equal(profileFromConfig(null), null);
  });

  it("a set active profile is used by the planner — only that person's cuisines appear", () => {
    // Wife-style profile: Mexican only, chicken anchor.
    setActiveProfile(db, { cuisines: { yes: ["Mexican"], lightOnly: [], no: [] }, anchorProteins: ["chicken tenders"], mealsPerDay: 3, cookDaysPerWeek: 2, wasteDial: "minimize-waste" });
    addUserMeal(db, { slot: "main", name: "Italian baked ziti", cuisine: "Italian", protein: "chicken tenders", kcal: 700, protein_g: 40, ingredients: ["pasta", "chicken tenders"] });
    const plan = planWeek(db, { weekStart: "2026-06-07" });
    const mains = plan.days.flatMap(d => [d.meals[1].name, d.meals[2].name]);
    // Italian meal is excluded (not an approved cuisine for this person)
    assert.ok(!mains.includes("Italian baked ziti"));
    // the Mexican library main is present
    assert.ok(mains.some(n => /fajita/i.test(n)));
  });

  it("an explicit opts.profile still overrides the stored one", () => {
    setActiveProfile(db, { cuisines: { yes: ["Mexican"], lightOnly: [], no: [] }, anchorProteins: ["chicken tenders"], mealsPerDay: 3, cookDaysPerWeek: 2, wasteDial: "minimize-waste" });
    const plan = planWeek(db, { weekStart: "2026-06-07", profile: OWNER_PROFILE });
    const mains = plan.days.flatMap(d => [d.meals[1].name, d.meals[2].name]);
    assert.ok(mains.some(n => /pork/i.test(n))); // pork is back via the owner profile
  });
});
