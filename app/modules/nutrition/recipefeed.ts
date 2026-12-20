// Recipe feed — real recipes that actually change (docs/RECIPES.md).
//
// The problem this fixes, in the owner's words on 2026-08-23:
//   "the recipes were suppose to change. the same ones have been there since
//    the beginning."
// He was right. The Recipes page reshuffled a fixed set written into the code,
// so it could never show anything new.
//
// This pulls real recipes from Spoonacular, filtered to HIS numbers — the
// calorie goal plus the sugar cap and fibre floor that his bloodwork drives
// (see modules/labtargets) — caches them on the Pi, refreshes weekly, and shows
// least-recently-seen first so the page keeps moving.
//
// Network is injected (fetchFn) so all of this is testable offline. With no API
// key configured nothing breaks: the feed stays empty and the page says why.
import { type DB } from "../../shared/db.ts";
import { todayLocal } from "../../shared/dates.ts";

export interface FeedRecipe {
  ext_id: string; title: string; image: string | null;
  kcal: number; protein_g: number; carbs_g: number; fat_g: number;
  fiber_g: number; sugar_g: number;
  servings: number; ready_minutes: number | null; source_url: string | null;
  ingredients: string[]; steps: string[];
}

export interface FeedRow extends FeedRecipe {
  id: number; fetched_at: string; last_shown_at: string | null; liked: number;
}

type FetchLike = (url: string) => Promise<{ json(): Promise<any> }>;
const defaultFetch = ((globalThis as any).fetch as unknown) as FetchLike;
const r1 = (x: number) => Math.round(x * 10) / 10;
const today = () => todayLocal();

export function initRecipeFeed(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS recipe_feed (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ext_id TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      image TEXT,
      kcal REAL DEFAULT 0, protein_g REAL DEFAULT 0, carbs_g REAL DEFAULT 0,
      fat_g REAL DEFAULT 0, fiber_g REAL DEFAULT 0, sugar_g REAL DEFAULT 0,
      servings INTEGER DEFAULT 1, ready_minutes INTEGER, source_url TEXT,
      ingredients TEXT NOT NULL DEFAULT '[]',
      steps TEXT NOT NULL DEFAULT '[]',
      fetched_at TEXT NOT NULL,
      last_shown_at TEXT,
      liked INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS idx_feed_shown ON recipe_feed(last_shown_at);
  `);
}

/* --------------------------------------------------------------- normalise -- */

const nutrient = (r: any, name: string): number => {
  const n = (r?.nutrition?.nutrients ?? []).find((x: any) => String(x?.name ?? "").toLowerCase() === name.toLowerCase());
  return n && Number.isFinite(n.amount) ? Number(n.amount) : 0;
};

export function normalizeSpoonacular(r: any): FeedRecipe | null {
  const id = r?.id != null ? String(r.id) : null;
  const title = r?.title ? String(r.title) : null;
  if (!id || !title) return null;
  const kcal = Math.round(nutrient(r, "Calories"));
  if (!(kcal > 0)) return null;                       // unusable without calories

  const ingredients: string[] = (r?.nutrition?.ingredients ?? r?.extendedIngredients ?? [])
    .map((i: any) => {
      const amt = i?.amount != null ? `${Math.round(Number(i.amount) * 100) / 100} ` : "";
      const unit = i?.unit ? `${i.unit} ` : "";
      return `${amt}${unit}${i?.name ?? i?.original ?? ""}`.trim();
    })
    .filter((s: string) => s.length > 0);

  const steps: string[] = (r?.analyzedInstructions ?? [])
    .flatMap((b: any) => b?.steps ?? [])
    .map((s: any) => String(s?.step ?? "").trim())
    .filter((s: string) => s.length > 0);

  return {
    ext_id: id, title,
    image: r?.image ? String(r.image) : null,
    kcal, protein_g: r1(nutrient(r, "Protein")), carbs_g: r1(nutrient(r, "Carbohydrates")),
    fat_g: r1(nutrient(r, "Fat")), fiber_g: r1(nutrient(r, "Fiber")), sugar_g: r1(nutrient(r, "Sugar")),
    servings: Number(r?.servings) > 0 ? Number(r.servings) : 1,
    ready_minutes: Number.isFinite(r?.readyInMinutes) ? Number(r.readyInMinutes) : null,
    source_url: r?.sourceUrl ? String(r.sourceUrl) : null,
    ingredients, steps,
  };
}

/* ------------------------------------------------------------------ fetch -- */

export interface FetchOpts {
  apiKey: string;
  maxCalories?: number; maxSugar?: number; minFiber?: number; minProtein?: number;
  number?: number; offset?: number; fetchFn?: FetchLike;
}

/**
 * One page of recipes that fit the targets. Returns [] on any API trouble.
 *
 * NOTE ON OFFSET (bug found 2026-08-23): an earlier version asked for a random
 * page number up to 400 to get variety. With the nutrition filters applied the
 * result set is far smaller than that, so the request landed past the end and
 * returned zero — which surfaced as "the recipe service returned nothing" and
 * looked like a broken key. `sort=random` already varies the results, so no
 * offset is needed and none is sent unless a caller explicitly asks for one.
 */
export async function fetchRecipes(o: FetchOpts): Promise<FeedRecipe[]> {
  const f = o.fetchFn ?? defaultFetch;
  const p = new URLSearchParams({
    apiKey: o.apiKey,
    number: String(o.number ?? 20),
    addRecipeNutrition: "true",
    addRecipeInstructions: "true",
    instructionsRequired: "true",
    sort: "random",
  });
  if (o.offset) p.set("offset", String(o.offset));
  // Only send the filters we actually have. Sending maxSugar=0 would return
  // nothing, which would look like a broken feed rather than a strict filter.
  if (o.maxCalories) p.set("maxCalories", String(Math.round(o.maxCalories)));
  if (o.maxSugar) p.set("maxSugar", String(Math.round(o.maxSugar)));
  if (o.minFiber) p.set("minFiber", String(Math.round(o.minFiber)));
  if (o.minProtein) p.set("minProtein", String(Math.round(o.minProtein)));

  const res = await (await f(`https://api.spoonacular.com/recipes/complexSearch?${p.toString()}`)).json();
  const list: any[] = res?.results ?? [];
  return list.map(normalizeSpoonacular).filter((x): x is FeedRecipe => x !== null);
}

/* ------------------------------------------------------------------ store -- */

export function upsertRecipes(db: DB, recipes: FeedRecipe[], fetchedAt = today()): number {
  const ins = db.prepare(
    `INSERT INTO recipe_feed
      (ext_id,title,image,kcal,protein_g,carbs_g,fat_g,fiber_g,sugar_g,servings,ready_minutes,source_url,ingredients,steps,fetched_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(ext_id) DO UPDATE SET fetched_at=excluded.fetched_at`
  );
  let added = 0;
  for (const r of recipes) {
    const before = db.prepare(`SELECT COUNT(*) AS c FROM recipe_feed`).get() as { c: number };
    ins.run(r.ext_id, r.title, r.image, r.kcal, r.protein_g, r.carbs_g, r.fat_g, r.fiber_g, r.sugar_g,
            r.servings, r.ready_minutes, r.source_url, JSON.stringify(r.ingredients), JSON.stringify(r.steps), fetchedAt);
    const after = db.prepare(`SELECT COUNT(*) AS c FROM recipe_feed`).get() as { c: number };
    if (after.c > before.c) added++;
  }
  return added;
}

const parse = (row: any): FeedRow => ({
  ...row,
  ingredients: JSON.parse(row.ingredients || "[]"),
  steps: JSON.parse(row.steps || "[]"),
});

export interface FeedStatus {
  configured: boolean; count: number; lastFetched: string | null; stale: boolean; note: string;
}
export function feedStatus(db: DB, apiKey?: string, asOf = today()): FeedStatus {
  const row = db.prepare(`SELECT COUNT(*) AS c, MAX(fetched_at) AS last FROM recipe_feed`)
    .get() as { c: number; last: string | null };
  const stale = !row.last || daysBetween(row.last, asOf) >= 7;
  return {
    configured: !!apiKey, count: row.c, lastFetched: row.last, stale,
    note: !apiKey
      ? "Add a free Spoonacular key on the Pi and the recipes start changing every week."
      : row.c === 0 ? "No recipes pulled yet — tap Get new recipes."
      : stale ? "These are over a week old; a fresh batch is due."
      : `${row.c} recipes on hand, last pulled ${row.last}.`,
  };
}
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
}

/**
 * Least-recently-shown first, so the page keeps moving instead of settling on
 * the same handful. Marks what it hands back as shown today.
 */
export function pickRecipes(db: DB, limit = 6, asOf = today()): FeedRow[] {
  const rows = db.prepare(
    `SELECT * FROM recipe_feed
     ORDER BY liked DESC, (last_shown_at IS NULL) DESC, last_shown_at ASC, RANDOM()
     LIMIT ?`
  ).all(limit) as any[];
  const picked = rows.map(parse);
  const mark = db.prepare(`UPDATE recipe_feed SET last_shown_at=? WHERE id=?`);
  for (const r of picked) mark.run(asOf, r.id);
  return picked;
}

export function setLiked(db: DB, id: number, liked: boolean): void {
  db.prepare(`UPDATE recipe_feed SET liked=? WHERE id=?`).run(liked ? 1 : 0, id);
}
export function getRecipe(db: DB, id: number): FeedRow | undefined {
  const row = db.prepare(`SELECT * FROM recipe_feed WHERE id=?`).get(id) as any;
  return row ? parse(row) : undefined;
}
export function clearFeed(db: DB): void { db.exec(`DELETE FROM recipe_feed`); }

/* ---------------------------------------------------------------- refresh -- */

export interface RefreshResult { ok: boolean; added: number; total: number; reason?: string }

/**
 * Pull a fresh batch if the feed is stale (or forced). A random offset is used
 * so repeated pulls don't return the same page of results.
 */
export async function refreshFeed(
  db: DB,
  o: { apiKey?: string; maxCalories?: number; maxSugar?: number; minFiber?: number; minProtein?: number;
       force?: boolean; number?: number; fetchFn?: FetchLike; asOf?: string },
): Promise<RefreshResult> {
  const asOf = o.asOf ?? today();
  const total = () => (db.prepare(`SELECT COUNT(*) AS c FROM recipe_feed`).get() as { c: number }).c;
  if (!o.apiKey) {
    return { ok: false, added: 0, total: total(), reason: "No Spoonacular key configured on the Pi." };
  }
  const st = feedStatus(db, o.apiKey, asOf);
  if (!st.stale && !o.force) return { ok: true, added: 0, total: st.count, reason: "Already fresh." };

  try {
    const base = { apiKey: o.apiKey, number: o.number ?? 20, fetchFn: o.fetchFn };
    let batch = await fetchRecipes({
      ...base, maxCalories: o.maxCalories, maxSugar: o.maxSugar,
      minFiber: o.minFiber, minProtein: o.minProtein,
    });
    // If the full filter set finds nothing, relax the fibre floor before giving
    // up — it's the strictest of the three and the one most likely to empty the
    // result set on any given day. Calories and sugar matter more for him.
    if (!batch.length && o.minFiber) {
      batch = await fetchRecipes({ ...base, maxCalories: o.maxCalories, maxSugar: o.maxSugar });
    }
    if (!batch.length) {
      return { ok: false, added: 0, total: total(), reason: "The recipe service returned nothing, even with the fibre filter relaxed. The daily free quota may be used up — try again tomorrow." };
    }
    const added = upsertRecipes(db, batch, asOf);
    return { ok: true, added, total: total() };
  } catch (e) {
    return { ok: false, added: 0, total: total(), reason: `Couldn't reach the recipe service (${String((e as Error).message ?? e)}).` };
  }
}
