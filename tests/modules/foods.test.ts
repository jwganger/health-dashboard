import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeOFF, normalizeUSDA, lookupBarcode, searchOpenFoodFacts, searchUSDA, searchFoods, scoreFood } from "../../app/modules/nutrition/foods.ts";
void scoreFood;

const fake = (payload: any) => async (_url: string) => ({ json: async () => payload });

const OFF_PRODUCT = { code: "009800895007", product_name: "Peanut Butter", brands: "Jif",
  nutriments: { "energy-kcal_100g": 588, proteins_100g: 22.5, carbohydrates_100g: 22.5, fat_100g: 50, sodium_100g: 0.36 } };
const USDA_FOOD = { fdcId: 171706, description: "Egg, whole, raw",
  foodNutrients: [
    { nutrientName: "Energy", unitName: "KCAL", value: 143 },
    { nutrientName: "Protein", unitName: "G", value: 12.6 },
    { nutrientName: "Carbohydrate, by difference", unitName: "G", value: 0.72 },
    { nutrientName: "Total lipid (fat)", unitName: "G", value: 9.51 },
    { nutrientName: "Sodium, Na", unitName: "MG", value: 142 },
  ] };

describe("food lookup — search + barcode (MyFitnessPal parity)", () => {
  it("normalizes an Open Food Facts product per 100 g", () => {
    const r = normalizeOFF(OFF_PRODUCT);
    assert.equal(r.name, "Peanut Butter"); assert.equal(r.brand, "Jif");
    assert.equal(r.kcal, 588); assert.equal(r.protein_g, 22.5); assert.equal(r.fat_g, 50);
    assert.equal(r.sodium_mg, 360); // 0.36 g -> 360 mg
  });
  it("normalizes a USDA food by nutrient name", () => {
    const r = normalizeUSDA(USDA_FOOD);
    assert.equal(r.name, "Egg, whole, raw"); assert.equal(r.kcal, 143);
    assert.equal(r.protein_g, 12.6); assert.equal(r.fat_g, 9.5); assert.equal(r.sodium_mg, 142);
  });
  it("barcode lookup returns a food, or null when not found", async () => {
    const hit = await lookupBarcode("009800895007", { fetchFn: fake({ status: 1, product: OFF_PRODUCT }) });
    assert.equal(hit!.name, "Peanut Butter");
    const miss = await lookupBarcode("000", { fetchFn: fake({ status: 0 }) });
    assert.equal(miss, null);
  });
  it("text search parses Open Food Facts and USDA results", async () => {
    const off = await searchOpenFoodFacts("peanut butter", { fetchFn: fake({ products: [OFF_PRODUCT] }) });
    assert.equal(off.length, 1); assert.equal(off[0].source, "off");
    const usda = await searchUSDA("egg", "DEMO_KEY", { fetchFn: fake({ foods: [USDA_FOOD] }) });
    assert.equal(usda.length, 1); assert.equal(usda[0].source, "usda");
    assert.equal((await searchUSDA("egg", undefined)).length, 0); // no key -> no USDA call
  });
  it("combined search returns USDA first, then Open Food Facts", async () => {
    const all = await searchFoods("egg", { usdaApiKey: "K", fetchFn: fake({ foods: [USDA_FOOD], products: [OFF_PRODUCT] }) });
    assert.equal(all[0].source, "usda");
    assert.ok(all.some(f => f.source === "off"));
  });
});

describe("search returns enough, ranked (2026-08-23 — 'very limited' report)", () => {
  const mkOFF = (name: string, brand?: string, kcal = 200) => ({
    code: name, product_name: name, brands: brand,
    nutriments: { "energy-kcal_100g": kcal, proteins_100g: 10, carbohydrates_100g: 10, fat_100g: 5 },
  });
  const mkUSDA = (desc: string, kcal = 150) => ({
    fdcId: desc, description: desc,
    foodNutrients: [
      { nutrientName: "Energy", unitName: "KCAL", value: kcal },
      { nutrientName: "Protein", unitName: "G", value: 20 },
      { nutrientName: "Carbohydrate, by difference", unitName: "G", value: 3 },
      { nutrientName: "Total lipid (fat)", unitName: "G", value: 4 },
    ],
  });

  it("asks each source for 25, not 10", async () => {
    let usdaUrl = "", offUrl = "";
    const spy = async (url: string) => {
      if (url.includes("nal.usda.gov")) { usdaUrl = url; return { json: async () => ({ foods: [] }) }; }
      offUrl = url; return { json: async () => ({ products: [] }) };
    };
    await searchFoods("chicken", { usdaApiKey: "k", fetchFn: spy });
    assert.match(usdaUrl, /pageSize=25/);
    assert.match(offUrl, /page_size=25/);
  });

  it("asks USDA for branded foods, not just lab entries", async () => {
    let usdaUrl = "";
    const spy = async (url: string) => {
      if (url.includes("nal.usda.gov")) { usdaUrl = url; return { json: async () => ({ foods: [] }) }; }
      return { json: async () => ({ products: [] }) };
    };
    await searchFoods("yogurt", { usdaApiKey: "k", fetchFn: spy });
    assert.match(usdaUrl, /dataType=Branded/);
  });

  it("returns far more than the old eight", async () => {
    const products = Array.from({ length: 25 }, (_, i) => mkOFF(`Greek Yogurt variety ${i}`, `Brand${i}`));
    const foods = Array.from({ length: 25 }, (_, i) => mkUSDA(`Yogurt, greek, plain, type ${i}`));
    const spy = async (url: string) =>
      url.includes("nal.usda.gov") ? { json: async () => ({ foods }) } : { json: async () => ({ products }) };
    const res = await searchFoods("greek yogurt", { usdaApiKey: "k", fetchFn: spy });
    assert.ok(res.length >= 40, `only got ${res.length}`);
  });

  it("puts the obvious match first instead of a lab entry", async () => {
    const products = [mkOFF("Greek Yogurt", "Chobani")];
    const foods = [
      mkUSDA("Yogurt, Greek, plain, nonfat, fortified with vitamin D"),
      mkUSDA("Beverages, yogurt drink, greek style, artificially sweetened"),
    ];
    const spy = async (url: string) =>
      url.includes("nal.usda.gov") ? { json: async () => ({ foods }) } : { json: async () => ({ products }) };
    const res = await searchFoods("greek yogurt", { usdaApiKey: "k", fetchFn: spy });
    assert.equal(res[0].name, "Greek Yogurt", `got "${res[0].name}" first`);
  });

  it("drops duplicates that appear in both sources", async () => {
    const products = [mkOFF("Peanut Butter", "Jif", 588)];
    const foods = [{ fdcId: 1, description: "Peanut Butter", brandName: "Jif",
      foodNutrients: [{ nutrientName: "Energy", unitName: "KCAL", value: 588 }] }];
    const spy = async (url: string) =>
      url.includes("nal.usda.gov") ? { json: async () => ({ foods }) } : { json: async () => ({ products }) };
    const res = await searchFoods("peanut butter", { usdaApiKey: "k", fetchFn: spy });
    assert.equal(res.length, 1, "the same product from two sources should appear once");
  });

  it("still works with no USDA key — just fewer results", async () => {
    const products = [mkOFF("Greek Yogurt", "Chobani")];
    const spy = async () => ({ json: async () => ({ products }) });
    const res = await searchFoods("greek yogurt", { fetchFn: spy });
    assert.equal(res.length, 1);
  });
});
