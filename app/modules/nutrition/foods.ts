// Food database lookup (BUILD_SPEC §5.1) — the "search a food / scan a barcode and
// get nutrition" loop, the way MyFitnessPal works. Sources: Open Food Facts
// (branded/barcode, no key) + USDA FoodData Central (generic, free key). Network
// is injected (fetchFn) so this is testable offline; the live endpoints pass real fetch.
export interface FoodResult {
  source: "off" | "usda"; id: string; name: string; brand?: string; serving: string;
  kcal: number; protein_g: number; carbs_g: number; fat_g: number; sodium_mg: number;
  fiber_g: number; sugar_g: number; // drive the bloodwork-based daily targets
  /** The serving printed on the label ("2 tbsp", "1 bar") and its weight in grams.
   *  Nutrition above stays per 100 g; these let the picker offer "1 serving" as
   *  the default instead of making you guess ounces (added 2026-09-24). */
  servingLabel?: string;
  servingGrams?: number;
}
type FetchLike = (url: string) => Promise<{ json(): Promise<any> }>;
const defaultFetch = ((globalThis as any).fetch as unknown) as FetchLike;
const r1 = (x: number) => Math.round(x * 10) / 10;
const num = (v: any) => { const x = typeof v === "string" ? parseFloat(v) : v; return Number.isFinite(x) ? x : 0; };

export function normalizeOFF(p: any): FoodResult {
  const n = p?.nutriments ?? {};
  const sodium_g = n.sodium_100g != null ? num(n.sodium_100g) : (n.salt_100g != null ? num(n.salt_100g) / 2.5 : 0);
  return {
    source: "off", id: String(p?.code ?? ""),
    name: p?.product_name || p?.generic_name || "Unknown food",
    brand: p?.brands || undefined, serving: "100 g",
    kcal: Math.round(num(n["energy-kcal_100g"])), protein_g: r1(num(n.proteins_100g)),
    carbs_g: r1(num(n.carbohydrates_100g)), fat_g: r1(num(n.fat_100g)), sodium_mg: Math.round(sodium_g * 1000),
    fiber_g: r1(num(n.fiber_100g)), sugar_g: r1(num(n.sugars_100g)),
    ...offServing(p),
  };
}
function offServing(p: any): { servingLabel?: string; servingGrams?: number } {
  const g = num(p?.serving_quantity);
  const unit = String(p?.serving_quantity_unit ?? "g").toLowerCase();
  if (!(g > 0) || (unit !== "g" && unit !== "ml")) return {};
  const label = String(p?.serving_size ?? "").replace(/\s*\(.*\)\s*$/, "").trim() || `${g} g`;
  return { servingLabel: label, servingGrams: g };
}
function usdaServing(f: any): { servingLabel?: string; servingGrams?: number } {
  const g = num(f?.servingSize);
  const unit = String(f?.servingSizeUnit ?? "").toLowerCase();
  if (!(g > 0) || (unit !== "g" && unit !== "grm" && unit !== "ml")) return {};
  const label = String(f?.householdServingFullText ?? "").trim() || `${g} g`;
  return { servingLabel: label, servingGrams: g };
}
export function normalizeUSDA(f: any): FoodResult {
  const ns: any[] = f?.foodNutrients ?? [];
  const pick = (re: RegExp, unit?: string) => {
    const m = ns.find(x => re.test(String(x.nutrientName ?? "")) && (!unit || String(x.unitName ?? "").toUpperCase() === unit));
    return m ? num(m.value) : 0;
  };
  return {
    source: "usda", id: String(f?.fdcId ?? ""), name: f?.description || "Unknown food",
    brand: f?.brandName || f?.brandOwner || undefined, serving: "100 g",
    kcal: Math.round(pick(/energy/i, "KCAL")), protein_g: r1(pick(/protein/i)),
    carbs_g: r1(pick(/carbohydrate/i)), fat_g: r1(pick(/total lipid|fat/i)), sodium_mg: Math.round(pick(/sodium/i)),
    fiber_g: r1(pick(/fiber/i)), sugar_g: r1(pick(/^sugars/i)),
    ...usdaServing(f),
  };
}

export async function lookupBarcode(code: string, opts: { fetchFn?: FetchLike } = {}): Promise<FoodResult | null> {
  const f = opts.fetchFn ?? defaultFetch;
  const res = await (await f(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`)).json();
  return res?.status === 1 && res.product ? normalizeOFF(res.product) : null;
}
// How many to ask each source for. Was 10 each, which — combined with the page
// showing only the first 8 — is why food search felt far thinner than
// MyFitnessPal (reported 2026-08-23).
const PAGE_SIZE = 25;

export async function searchOpenFoodFacts(query: string, opts: { fetchFn?: FetchLike } = {}): Promise<FoodResult[]> {
  const f = opts.fetchFn ?? defaultFetch;
  const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}&search_simple=1&action=process&json=1&page_size=${PAGE_SIZE}`;
  const res = await (await f(url)).json();
  return (res?.products ?? []).map(normalizeOFF).filter((x: FoodResult) => x.name !== "Unknown food" && x.kcal > 0);
}
export async function searchUSDA(query: string, apiKey: string | undefined, opts: { fetchFn?: FetchLike } = {}): Promise<FoodResult[]> {
  if (!apiKey) return [];
  const f = opts.fetchFn ?? defaultFetch;
  // dataType matters: without it USDA returns mostly generic lab entries
  // ("Chicken, broilers or fryers, breast, meat only, raw"). Branded is their
  // packaged-food set — the things with a label on them, which is what people
  // actually search for.
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?query=${encodeURIComponent(query)}`
    + `&pageSize=${PAGE_SIZE}&dataType=Branded,SR%20Legacy,Foundation&api_key=${apiKey}`;
  const res = await (await f(url)).json();
  return (res?.foods ?? []).map(normalizeUSDA).filter((x: FoodResult) => x.kcal > 0);
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/**
 * Rank a result against what was typed. Concatenating two API responses put
 * generic USDA rows first regardless of relevance, so a search for "greek
 * yogurt" could bury the obvious answer below eight lab entries.
 */
export function scoreFood(f: FoodResult, query: string): number {
  const q = norm(query), name = norm(f.name), full = norm(`${f.brand ?? ""} ${f.name}`);
  const words = q.split(" ").filter(Boolean);
  let s = 0;
  if (name === q) s += 300;                                  // exact
  else if (name.startsWith(q)) s += 200;                     // "chicken breast…"
  else if (name.includes(q)) s += 120;                       // contains the phrase
  const hits = words.filter(w => full.includes(w)).length;
  s += (hits / Math.max(1, words.length)) * 80;              // how much of the query matched
  if (hits === 0) s -= 100;                                  // matched nothing typed
  s -= Math.min(40, name.length / 4);                        // prefer concise names
  if (f.brand) s += 10;                                      // branded items are recognisable
  if (f.protein_g > 0 && f.carbs_g > 0) s += 5;              // complete data
  return s;
}

export async function searchFoods(query: string, opts: { usdaApiKey?: string; fetchFn?: FetchLike } = {}): Promise<FoodResult[]> {
  const [off, usda] = await Promise.all([
    searchOpenFoodFacts(query, opts).catch(() => [] as FoodResult[]),
    searchUSDA(query, opts.usdaApiKey, opts).catch(() => [] as FoodResult[]),
  ]);
  // Drop duplicates across the two sources (same brand + name + calories).
  const seen = new Set<string>();
  const merged: FoodResult[] = [];
  for (const f of [...usda, ...off]) {
    const key = `${norm(f.brand ?? "")}|${norm(f.name)}|${Math.round(f.kcal)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(f);
  }
  return merged.sort((a, b) => scoreFood(b, query) - scoreFood(a, query));
}
