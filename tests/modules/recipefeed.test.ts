// Recipe feed — the fix for "the recipes were suppose to change. the same ones
// have been there since the beginning" (2026-08-23).
//
// The property that matters: the page must not settle on the same handful.
// Everything else is secondary.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import {
  initRecipeFeed, normalizeSpoonacular, fetchRecipes, upsertRecipes,
  pickRecipes, feedStatus, refreshFeed, setLiked, getRecipe, clearFeed,
} from "../../app/modules/nutrition/recipefeed.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initRecipeFeed(db); });

const spoon = (id: number, title: string, kcal = 450, sugar = 6, fiber = 9) => ({
  id, title, servings: 2, readyInMinutes: 25, image: "http://img/x.jpg",
  sourceUrl: "http://example.com/r",
  nutrition: {
    nutrients: [
      { name: "Calories", amount: kcal }, { name: "Protein", amount: 38 },
      { name: "Carbohydrates", amount: 30 }, { name: "Fat", amount: 12 },
      { name: "Fiber", amount: fiber }, { name: "Sugar", amount: sugar },
    ],
    ingredients: [{ name: "chicken breast", amount: 8, unit: "oz" }, { name: "broccoli", amount: 1, unit: "cup" }],
  },
  analyzedInstructions: [{ steps: [{ step: "Season the chicken." }, { step: "Roast for 20 minutes." }] }],
});
const fakeApi = (results: any[]) => async (_url: string) => ({ json: async () => ({ results }) });

describe("reading a recipe from the service", () => {
  it("pulls out the numbers that matter, plus ingredients and steps", () => {
    const r = normalizeSpoonacular(spoon(1, "Roast Chicken & Broccoli"))!;
    assert.equal(r.title, "Roast Chicken & Broccoli");
    assert.equal(r.kcal, 450);
    assert.equal(r.protein_g, 38);
    assert.equal(r.fiber_g, 9);
    assert.equal(r.sugar_g, 6);
    assert.equal(r.ready_minutes, 25);
    assert.deepEqual(r.ingredients, ["8 oz chicken breast", "1 cup broccoli"]);
    assert.equal(r.steps.length, 2);
  });

  it("skips anything with no calorie information rather than showing a zero", () => {
    assert.equal(normalizeSpoonacular({ id: 2, title: "Mystery", nutrition: { nutrients: [] } }), null);
    assert.equal(normalizeSpoonacular({ title: "No id" }), null);
  });

  it("asks the service for his limits, not generic recipes", async () => {
    let asked = "";
    const spy = async (url: string) => { asked = url; return { json: async () => ({ results: [] }) }; };
    await fetchRecipes({ apiKey: "k", maxCalories: 600, maxSugar: 50, minFiber: 10, fetchFn: spy });
    assert.match(asked, /maxCalories=600/);
    assert.match(asked, /maxSugar=50/);
    assert.match(asked, /minFiber=10/);
    assert.match(asked, /addRecipeNutrition=true/);
  });

  it("never asks for a page past the end of the results", async () => {
    // The 2026-08-23 bug: a random offset up to 400 was sent to get variety, but
    // with nutrition filters applied the result set is much smaller, so the
    // request landed past the end and returned zero recipes.
    let asked = "";
    const spy = async (url: string) => { asked = url; return { json: async () => ({ results: [] }) }; };
    await fetchRecipes({ apiKey: "k", maxCalories: 600, minFiber: 10, fetchFn: spy });
    assert.ok(!asked.includes("offset="), "no offset should be sent; sort=random already varies results");
    assert.match(asked, /sort=random/);
  });

  it("leaves a filter off entirely rather than sending zero", async () => {
    let asked = "";
    const spy = async (url: string) => { asked = url; return { json: async () => ({ results: [] }) }; };
    await fetchRecipes({ apiKey: "k", maxSugar: 0, fetchFn: spy });
    assert.ok(!asked.includes("maxSugar"), "maxSugar=0 would return nothing and look broken");
  });
});

describe("the feed keeps moving", () => {
  it("shows least-recently-seen first, so it does not settle on the same few", () => {
    upsertRecipes(db, [1, 2, 3, 4, 5, 6, 7, 8].map(i => normalizeSpoonacular(spoon(i, `Recipe ${i}`))!), "2026-08-23");
    const first = pickRecipes(db, 4, "2026-08-23").map(r => r.title);
    const second = pickRecipes(db, 4, "2026-08-24").map(r => r.title);
    assert.equal(first.length, 4);
    assert.equal(second.length, 4);
    for (const t of second) assert.ok(!first.includes(t), `"${t}" was shown twice in a row`);
  });

  it("keeps the ones you said to keep at the top", () => {
    upsertRecipes(db, [1, 2, 3, 4, 5, 6].map(i => normalizeSpoonacular(spoon(i, `Recipe ${i}`))!), "2026-08-23");
    const keep = getRecipe(db, 3)!;
    setLiked(db, keep.id, true);
    assert.equal(pickRecipes(db, 2, "2026-08-25")[0].title, keep.title);
  });

  it("does not store the same recipe twice", () => {
    const batch = [normalizeSpoonacular(spoon(1, "Chili"))!];
    assert.equal(upsertRecipes(db, batch, "2026-08-23"), 1);
    assert.equal(upsertRecipes(db, batch, "2026-08-30"), 0, "same recipe again should not duplicate");
  });
});

describe("knowing when it's stale", () => {
  it("is stale when empty, fresh after a pull, stale again a week later", () => {
    assert.equal(feedStatus(db, "k", "2026-08-23").stale, true);
    upsertRecipes(db, [normalizeSpoonacular(spoon(1, "Chili"))!], "2026-08-23");
    assert.equal(feedStatus(db, "k", "2026-08-25").stale, false);
    assert.equal(feedStatus(db, "k", "2026-08-31").stale, true);
  });

  it("says plainly when there is no key, instead of looking broken", () => {
    const s = feedStatus(db, undefined, "2026-08-23");
    assert.equal(s.configured, false);
    assert.match(s.note, /free Spoonacular key/);
  });
});

describe("refreshing", () => {
  it("pulls a batch and reports how many are new", async () => {
    const res = await refreshFeed(db, {
      apiKey: "k", maxCalories: 600, fetchFn: fakeApi([spoon(1, "A"), spoon(2, "B"), spoon(3, "C")]), asOf: "2026-08-23",
    });
    assert.equal(res.ok, true);
    assert.equal(res.added, 3);
    assert.equal(res.total, 3);
  });

  it("does nothing when the feed is still fresh, unless forced", async () => {
    const fn = fakeApi([spoon(1, "A")]);
    await refreshFeed(db, { apiKey: "k", fetchFn: fn, asOf: "2026-08-23" });
    const skip = await refreshFeed(db, { apiKey: "k", fetchFn: fn, asOf: "2026-08-24" });
    assert.equal(skip.added, 0);
    assert.match(skip.reason ?? "", /Already fresh/);
    const forced = await refreshFeed(db, { apiKey: "k", force: true, fetchFn: fakeApi([spoon(9, "New one")]), asOf: "2026-08-24" });
    assert.equal(forced.added, 1);
  });

  it("explains itself when there is no key", async () => {
    const res = await refreshFeed(db, { fetchFn: fakeApi([spoon(1, "A")]), asOf: "2026-08-23" });
    assert.equal(res.ok, false);
    assert.match(res.reason ?? "", /No Spoonacular key/);
  });

  it("relaxes the fibre floor before giving up", async () => {
    // Tight filters find nothing; the retry without minFiber finds something.
    let call = 0;
    const twoTries = async (url: string) => {
      call++;
      const hasFiber = url.includes("minFiber");
      return { json: async () => ({ results: hasFiber ? [] : [spoon(1, "Fallback Chili")] }) };
    };
    const res = await refreshFeed(db, { apiKey: "k", minFiber: 10, maxCalories: 600, fetchFn: twoTries, asOf: "2026-08-23" });
    assert.equal(call, 2, "should try again without the fibre floor");
    assert.equal(res.ok, true);
    assert.equal(res.added, 1);
  });

  it("explains itself when even the relaxed search returns nothing", async () => {
    const res = await refreshFeed(db, { apiKey: "k", minFiber: 10, fetchFn: fakeApi([]), asOf: "2026-08-23" });
    assert.equal(res.ok, false);
    assert.match(res.reason ?? "", /fibre filter relaxed/);
  });

  it("survives the network failing without losing what's stored", async () => {
    upsertRecipes(db, [normalizeSpoonacular(spoon(1, "Chili"))!], "2026-08-01");
    const boom = async () => { throw new Error("offline"); };
    const res = await refreshFeed(db, { apiKey: "k", fetchFn: boom as any, asOf: "2026-08-23" });
    assert.equal(res.ok, false);
    assert.equal(res.total, 1, "existing recipes must survive a failed refresh");
    assert.match(res.reason ?? "", /Couldn't reach/);
  });

  it("clears out when asked", () => {
    upsertRecipes(db, [normalizeSpoonacular(spoon(1, "Chili"))!], "2026-08-23");
    clearFeed(db);
    assert.equal(feedStatus(db, "k", "2026-08-23").count, 0);
  });
});
