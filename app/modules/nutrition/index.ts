// Nutrition module (BUILD_SPEC §5): food logging (meal=EVENT, totals=READINGs so
// calories/protein feed goals/health-link), recipes, blocklist, and the weekly
// meal planner with labs-steering (adjust AND explain) + consolidated grocery list.
import {
  type DB, getDefinitionByKey, insertDefinition, insertEvent, insertReading,
} from "../../shared/db.ts";
import { type Profile, type Meal, type Ingredient, OWNER_PROFILE, BREAKFASTS, MAINS } from "./profile.ts";
import { getCalorieGoal } from "./calories.ts";

/* ---------- setup ---------- */
const NUTRIENTS: Array<{ key: string; name: string; unit: string }> = [
  { key: "calories", name: "Calories", unit: "kcal" },
  { key: "protein", name: "Protein", unit: "g" },
  { key: "carbs", name: "Carbohydrate", unit: "g" },
  { key: "fat", name: "Fat", unit: "g" },
  { key: "sodium", name: "Sodium", unit: "mg" },
  // Tracked because bloodwork can set targets on them (see modules/labtargets).
  { key: "fiber", name: "Fiber", unit: "g" },
  { key: "sugar", name: "Sugar", unit: "g" },
];
export function initNutrition(db: DB): void {
  for (const n of NUTRIENTS)
    if (!getDefinitionByKey(db, n.key))
      insertDefinition(db, { key: n.key, name: n.name, unit: n.unit, category: "nutrition", default_low: null, default_high: null, notes: null });
  db.exec(`
    CREATE TABLE IF NOT EXISTS recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, cuisine TEXT,
      servings INTEGER NOT NULL DEFAULT 1, kcal REAL DEFAULT 0, protein_g REAL DEFAULT 0,
      liked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS recipe_ingredients (
      id INTEGER PRIMARY KEY AUTOINCREMENT, recipe_id INTEGER NOT NULL REFERENCES recipes(id),
      name TEXT NOT NULL, qty REAL DEFAULT 1, kcal REAL DEFAULT 0, protein_g REAL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS blocklist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL CHECK(type IN ('meal','ingredient')),
      target TEXT NOT NULL,
      mode TEXT NOT NULL CHECK(mode IN ('absolute','not_noticeable')) DEFAULT 'absolute',
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS user_meals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slot TEXT NOT NULL CHECK(slot IN ('breakfast','lunch','dinner','main','snack')),
      name TEXT NOT NULL, cuisine TEXT DEFAULT 'American', protein TEXT DEFAULT '',
      lean INTEGER DEFAULT 1, has_cheese INTEGER DEFAULT 0, high_sodium INTEGER DEFAULT 0,
      kcal REAL DEFAULT 0, protein_g REAL DEFAULT 0, ingredients TEXT DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS favorites (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
      kcal REAL DEFAULT 0, protein_g REAL DEFAULT 0, carbs_g REAL DEFAULT 0, fat_g REAL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
  `);
}

/* ---------- food logging (totals -> readings) ---------- */
export interface MealTotals { kcal: number; protein_g: number; carbs_g?: number; fat_g?: number; sodium_mg?: number; fiber_g?: number; sugar_g?: number }
export function logMeal(db: DB, x: { date: string; name: string; category?: string; totals: MealTotals }): number {
  const ev = insertEvent(db, { type: "meal", occurred_at: x.date, source: x.name, notes: x.category ?? null });
  const put = (key: string, val: number | undefined, unit: string) => {
    if (val == null) return;
    insertReading(db, { definition_id: getDefinitionByKey(db, key)!.id, event_id: ev, value: val, unit, measured_at: x.date, ref_low: null, ref_high: null, ref_source: "log" });
  };
  put("calories", x.totals.kcal, "kcal"); put("protein", x.totals.protein_g, "g");
  put("carbs", x.totals.carbs_g, "g"); put("fat", x.totals.fat_g, "g"); put("sodium", x.totals.sodium_mg, "mg");
  put("fiber", x.totals.fiber_g, "g"); put("sugar", x.totals.sugar_g, "g");
  return ev;
}
export function dailyTotals(db: DB, date: string): { kcal: number; protein_g: number } {
  const sum = (key: string) => (db.prepare(
    `SELECT COALESCE(SUM(r.value),0) AS s FROM readings r
     JOIN definitions d ON d.id=r.definition_id
     JOIN events e ON e.id=r.event_id
     WHERE d.key=? AND e.type='meal' AND substr(r.measured_at,1,10)=?`
  ).get(key, date) as { s: number }).s;
  return { kcal: sum("calories"), protein_g: sum("protein") };
}

/* ---------- food diary (MyFitnessPal-style: entries grouped by meal section) ---------- */
export interface DiaryEntry { id: number; name: string; category: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number }
export function diaryForDay(db: DB, date: string): DiaryEntry[] {
  const rows = db.prepare(
    `SELECT e.id AS id, e.source AS name, COALESCE(e.notes,'') AS category,
            COALESCE(SUM(CASE WHEN d.key='calories' THEN r.value END),0) AS kcal,
            COALESCE(SUM(CASE WHEN d.key='protein'  THEN r.value END),0) AS protein_g,
            COALESCE(SUM(CASE WHEN d.key='carbs'    THEN r.value END),0) AS carbs_g,
            COALESCE(SUM(CASE WHEN d.key='fat'      THEN r.value END),0) AS fat_g
     FROM events e LEFT JOIN readings r ON r.event_id=e.id LEFT JOIN definitions d ON d.id=r.definition_id
     WHERE e.type='meal' AND substr(e.occurred_at,1,10)=? GROUP BY e.id ORDER BY e.id`
  ).all(date) as any[];
  return rows.map(r => ({ id: r.id, name: r.name, category: (r.category || "other").toLowerCase(), kcal: Math.round(r.kcal), protein_g: Math.round(r.protein_g), carbs_g: Math.round(r.carbs_g), fat_g: Math.round(r.fat_g) }));
}
// A mis-logged food entry can be removed (unlike meds, food diary lines aren't medical history).
export function deleteMealEntry(db: DB, eventId: number): void {
  db.prepare(`DELETE FROM readings WHERE event_id=?`).run(eventId);
  db.prepare(`DELETE FROM events WHERE id=? AND type='meal'`).run(eventId);
}

/* ---------- favorites (saved single foods or built dishes for one-tap logging) ---------- */
export interface Favorite { id: number; name: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number }
export function addFavorite(db: DB, x: { name: string; kcal?: number; protein_g?: number; carbs_g?: number; fat_g?: number }): number {
  return Number(db.prepare(`INSERT INTO favorites (name,kcal,protein_g,carbs_g,fat_g) VALUES (?,?,?,?,?)`)
    .run(x.name, Math.round(x.kcal ?? 0), Math.round(x.protein_g ?? 0), Math.round(x.carbs_g ?? 0), Math.round(x.fat_g ?? 0)).lastInsertRowid);
}
export function listFavorites(db: DB): Favorite[] {
  return db.prepare(`SELECT id,name,kcal,protein_g,carbs_g,fat_g FROM favorites ORDER BY name`).all() as unknown as Favorite[];
}
export function deleteFavorite(db: DB, id: number): void { db.prepare(`DELETE FROM favorites WHERE id=?`).run(id); }

/* ---------- recipes (first-class, reusable) ---------- */
export interface RecipeIngredient { name: string; qty?: number; kcal: number; protein_g: number }
export function createRecipe(db: DB, x: { name: string; cuisine?: string; servings?: number; ingredients: RecipeIngredient[] }): number {
  const servings = x.servings ?? 1;
  const kcal = x.ingredients.reduce((a, i) => a + i.kcal, 0) / servings;
  const protein = x.ingredients.reduce((a, i) => a + i.protein_g, 0) / servings;
  const id = Number((db.prepare(`INSERT INTO recipes (name,cuisine,servings,kcal,protein_g) VALUES (?,?,?,?,?)`)
    .run(x.name, x.cuisine ?? null, servings, kcal, protein)).lastInsertRowid);
  const ins = db.prepare(`INSERT INTO recipe_ingredients (recipe_id,name,qty,kcal,protein_g) VALUES (?,?,?,?,?)`);
  for (const i of x.ingredients) ins.run(id, i.name, i.qty ?? 1, i.kcal, i.protein_g);
  return id;
}
export function recipeTotals(db: DB, id: number): { kcal: number; protein_g: number } {
  return db.prepare(`SELECT kcal, protein_g FROM recipes WHERE id=?`).get(id) as { kcal: number; protein_g: number };
}
export function logRecipeAsMeal(db: DB, recipeId: number, date: string, servings = 1): number {
  const r = db.prepare(`SELECT name,kcal,protein_g FROM recipes WHERE id=?`).get(recipeId) as { name: string; kcal: number; protein_g: number };
  return logMeal(db, { date, name: r.name, totals: { kcal: r.kcal * servings, protein_g: r.protein_g * servings } });
}

/* ---------- blocklist (checked before any suggestion) ---------- */
export function block(db: DB, b: { type: "meal" | "ingredient"; target: string; mode?: "absolute" | "not_noticeable" }): void {
  db.prepare(`INSERT INTO blocklist (type,target,mode) VALUES (?,?,?)`).run(b.type, b.target.toLowerCase(), b.mode ?? "absolute");
}
export function listBlocks(db: DB) { return db.prepare(`SELECT * FROM blocklist`).all() as Array<{ type: string; target: string; mode: string }>; }
export function mealBlock(db: DB, meal: Meal): { blocked: boolean; reason?: string } {
  for (const b of listBlocks(db)) {
    if (b.type === "meal" && meal.name.toLowerCase() === b.target) return { blocked: true, reason: `meal blocked: ${meal.name}` };
    if (b.type === "ingredient") {
      const ing = meal.ingredients.find(i => i.name.toLowerCase() === b.target);
      if (ing && (b.mode === "absolute" || ing.noticeable)) return { blocked: true, reason: `contains blocked ingredient: ${b.target}` };
    }
  }
  return { blocked: false };
}

/* ---------- user-built meals (these feed the planner) ---------- */
export interface UserMealInput { slot: "breakfast" | "lunch" | "dinner" | "main" | "snack"; name: string; cuisine?: string; protein?: string; lean?: boolean; hasCheese?: boolean; highSodium?: boolean; kcal?: number; protein_g?: number; ingredients?: Array<string | Ingredient>; }
export function addUserMeal(db: DB, m: UserMealInput): number {
  const ings: Ingredient[] = (m.ingredients ?? []).map(i => typeof i === "string" ? { name: i, noticeable: true } : i);
  return Number(db.prepare(
    `INSERT INTO user_meals (slot,name,cuisine,protein,lean,has_cheese,high_sodium,kcal,protein_g,ingredients) VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(m.slot, m.name, m.cuisine ?? "American", m.protein ?? "", m.lean === false ? 0 : 1, m.hasCheese ? 1 : 0, m.highSodium ? 1 : 0, m.kcal ?? 0, m.protein_g ?? 0, JSON.stringify(ings)).lastInsertRowid);
}
export function deleteUserMeal(db: DB, id: number): void { db.prepare(`DELETE FROM user_meals WHERE id=?`).run(id); }
function rowToMeal(r: any): Meal { return { name: r.name, cuisine: r.cuisine, protein: r.protein, lean: !!r.lean, hasCheese: !!r.has_cheese, highSodium: !!r.high_sodium, kcal: r.kcal, protein_g: r.protein_g, ingredients: JSON.parse(r.ingredients || "[]") }; }
export function listUserMeals(db: DB, slot?: string): Array<Meal & { id: number; slot: string }> {
  const rows = (slot ? db.prepare(`SELECT * FROM user_meals WHERE slot=? ORDER BY id`).all(slot) : db.prepare(`SELECT * FROM user_meals ORDER BY id`).all()) as any[];
  return rows.map(r => ({ id: r.id, slot: r.slot, ...rowToMeal(r) }));
}
// Pools the planner draws from: the user's own meals first, then the library.
function breakfastPool(db: DB): Meal[] { return [...listUserMeals(db, "breakfast"), ...BREAKFASTS]; }
function mainPool(db: DB): Meal[] { return [...listUserMeals(db, "main"), ...listUserMeals(db, "lunch"), ...listUserMeals(db, "dinner"), ...MAINS]; }

/* ---------- current breakfast (you eat one for weeks, then switch) ---------- */
export function setCurrentBreakfast(db: DB, name: string): void {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  db.prepare(`INSERT INTO meta (k,v) VALUES ('current_breakfast',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).run(name);
}
export function getCurrentBreakfast(db: DB): string | null {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  const r = db.prepare(`SELECT v FROM meta WHERE k='current_breakfast'`).get() as { v: string } | undefined;
  return r?.v ?? null;
}

/* ---------- active per-person profile (loaded from config/profile.json at boot) ---------- */
// Stored in `meta` so the planner uses THIS person's cuisines/anchor-proteins.
// When unset (e.g. the owner's Pi, which has no config/profile.json), the planner
// falls back to OWNER_PROFILE — identical to the original behavior.
export function setActiveProfile(db: DB, p: Profile): void {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  db.prepare(`INSERT INTO meta (k,v) VALUES ('active_profile',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).run(JSON.stringify(p));
}
export function getActiveProfile(db: DB): Profile {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  const r = db.prepare(`SELECT v FROM meta WHERE k='active_profile'`).get() as { v: string } | undefined;
  return r ? JSON.parse(r.v) as Profile : OWNER_PROFILE;
}

/* ---------- weekly planner ---------- */
export interface LabSteer { ldl_high?: boolean; sodium_high?: boolean; vitamin_d_low?: boolean }
export interface PlanSlot { slot: "breakfast" | "lunch" | "dinner"; name: string; ingredients: string[]; leftover: boolean; kcal: number; protein_g: number }
export interface PlanDay { date: string; day: number; meals: PlanSlot[] }
export interface WeekPlan {
  weekStart: string; days: PlanDay[];
  grocery: Array<{ item: string; count: number }>;
  steering_notes: string[]; target_notes: string[];
}

function addDays(iso: string, n: number): string { return new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10); }

function eligibleMains(db: DB, profile: Profile, steer?: LabSteer): { ranked: Meal[]; notes: string[] } {
  const approved = new Set([...profile.cuisines.yes, ...profile.cuisines.lightOnly]);
  let ranked = mainPool(db).filter(m => approved.has(m.cuisine) && !mealBlock(db, m).blocked);
  const notes: string[] = [];
  if (steer?.ldl_high) { ranked = ranked.filter(m => !m.hasCheese); ranked = ranked.sort((a, b) => Number(b.lean) - Number(a.lean)); notes.push("Leaning toward lean cuts and dropping heavy-cheese dishes because your LDL came up."); }
  if (steer?.sodium_high) { ranked = ranked.sort((a, b) => Number(a.highSodium) - Number(b.highSodium)); notes.push("Favoring lower-sodium meals and tighter salt because your sodium is high."); }
  if (steer?.vitamin_d_low) notes.push("Working in more eggs and fortified foods to help with low vitamin D.");
  return { ranked, notes };
}

export function planWeek(db: DB, opts: { weekStart: string; profile?: Profile; targets?: { kcal: number; protein: number }; labSteer?: LabSteer }): WeekPlan {
  const profile = opts.profile ?? getActiveProfile(db);
  const { ranked, notes } = eligibleMains(db, profile, opts.labSteer);
  const breakfasts = breakfastPool(db).filter(b => !mealBlock(db, b).blocked);
  // Cook one pack at a time: the week runs in PROTEIN BLOCKS. Cook a pack of one
  // anchor protein, eat it down over consecutive days (cook day + leftovers), then
  // switch to the next protein. Never two proteins in the same day. Variety comes
  // from the dishes/sides within a block, not from mixing proteins.
  const anchors = profile.anchorProteins.map(a => a.split(" ")[0].toLowerCase());
  const groups = anchors.map(a => ranked.filter(m => m.protein.toLowerCase().includes(a))).filter(g => g.length > 0);
  const proteinGroups = groups.length ? groups : [ranked];
  const blockSize = Math.ceil(7 / proteinGroups.length);
  const blockOf = (d: number) => Math.min(proteinGroups.length - 1, Math.floor(d / blockSize));
  const cursor = proteinGroups.map(() => 0);
  const current = getCurrentBreakfast(db);
  const pinned = current ? breakfasts.find(b => b.name === current) : undefined;
  const toSlot = (m: Meal, slot: PlanSlot["slot"], leftover: boolean): PlanSlot => ({ slot, name: m.name, ingredients: m.ingredients.map(i => i.name), leftover, kcal: m.kcal, protein_g: m.protein_g });
  const days: PlanDay[] = [];
  for (let d = 0; d < 7; d++) {
    const bf = pinned ?? breakfasts[d % breakfasts.length];
    const gi = blockOf(d);
    const grp = proteinGroups[gi];
    const cookDay = d === 0 || blockOf(d) !== blockOf(d - 1); // first day of a block = cook a fresh pack
    const lunchMeal = grp[cursor[gi]++ % grp.length];
    const dinnerMeal = grp[cursor[gi]++ % grp.length];
    days.push({
      date: addDays(opts.weekStart, d), day: d,
      meals: [
        toSlot(bf, "breakfast", false),
        toSlot(lunchMeal, "lunch", !cookDay),   // non-cook days = eating down the batch
        toSlot(dinnerMeal, "dinner", !cookDay),
      ],
    });
  }
  return { weekStart: opts.weekStart, days, grocery: buildGrocery(days), steering_notes: notes, target_notes: targetNotes(days, opts.targets) };
}

function buildGrocery(days: PlanDay[]): Array<{ item: string; count: number }> {
  const m = new Map<string, number>();
  for (const day of days) for (const slot of day.meals) if (!slot.leftover) for (const ing of slot.ingredients) m.set(ing, (m.get(ing) ?? 0) + 1);
  return [...m.entries()].map(([item, count]) => ({ item, count })).sort((a, b) => b.count - a.count);
}
function targetNotes(days: PlanDay[], targets?: { kcal: number; protein: number }): string[] {
  if (!targets) return [];
  const avg = (k: "kcal" | "protein_g") => Math.round(days.reduce((a, d) => a + d.meals.reduce((s, m) => s + m[k], 0), 0) / days.length);
  const kcal = avg("kcal"), protein = avg("protein_g");
  return [`Plan averages ~${kcal} kcal and ${protein} g protein/day (targets: ${targets.kcal} kcal, ${targets.protein} g). The week is built to land near your goal.`];
}

// Reject one meal -> re-suggest only that slot (never the whole plan, §5.3).
export function rejectSlot(db: DB, plan: WeekPlan, dayIdx: number, slot: PlanSlot["slot"], opts: { profile?: Profile; labSteer?: LabSteer }): WeekPlan {
  const profile = opts.profile ?? getActiveProfile(db);
  const pool = slot === "breakfast" ? breakfastPool(db).filter(b => !mealBlock(db, b).blocked) : eligibleMains(db, profile, opts.labSteer).ranked;
  const cur = plan.days[dayIdx].meals.find(m => m.slot === slot)!;
  const alt = pool.find(m => m.name !== cur.name) ?? pool[0];
  const next: WeekPlan = structuredClone(plan);
  const target = next.days[dayIdx].meals.find(m => m.slot === slot)!;
  target.name = alt.name; target.ingredients = alt.ingredients.map(i => i.name); target.kcal = alt.kcal; target.protein_g = alt.protein_g; target.leftover = false;
  next.grocery = buildGrocery(next.days);
  return next;
}

// Calorie/protein targets derived from weight/goal/activity (§5.4), feeding the planner.
export function deriveDailyTargets(x: { weightLb: number; goal: "lose" | "maintain" | "gain"; activity: "low" | "moderate" | "high" }): { kcal: number; protein: number } {
  const kg = x.weightLb * 0.4536;
  const mult = x.activity === "low" ? 26 : x.activity === "high" ? 33 : 30; // kcal/kg rough
  let kcal = Math.round(kg * mult);
  if (x.goal === "lose") kcal -= 400; if (x.goal === "gain") kcal += 300;
  const protein = Math.round(x.weightLb * 0.8); // ~0.8 g/lb
  return { kcal, protein };
}

/* ---------- full macros (calories + protein/carbs/fat, with goals) ---------- */
export interface Macros { kcal: number; protein_g: number; carbs_g: number; fat_g: number; sodium_mg: number }
export function dailyMacros(db: DB, date: string): Macros {
  const sum = (key: string) => (db.prepare(
    `SELECT COALESCE(SUM(r.value),0) AS s FROM readings r
     JOIN definitions d ON d.id=r.definition_id JOIN events e ON e.id=r.event_id
     WHERE d.key=? AND e.type='meal' AND substr(r.measured_at,1,10)=?`).get(key, date) as { s: number }).s;
  return { kcal: Math.round(sum("calories")), protein_g: Math.round(sum("protein")), carbs_g: Math.round(sum("carbs")), fat_g: Math.round(sum("fat")), sodium_mg: Math.round(sum("sodium")) };
}
export interface MacroGoals { protein: number; carbs: number; fat: number }
export function getMacroGoals(db: DB): MacroGoals {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  const r = db.prepare(`SELECT v FROM meta WHERE k='macro_goals'`).get() as { v: string } | undefined;
  return r ? JSON.parse(r.v) : { protein: 150, carbs: 160, fat: 60 };
}
export function setMacroGoals(db: DB, g: Partial<MacroGoals>): void {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  const next = { ...getMacroGoals(db), ...g };
  db.prepare(`INSERT INTO meta (k,v) VALUES ('macro_goals',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).run(JSON.stringify(next));
}
export interface MacroSummary { date: string; totals: Macros; goals: MacroGoals; remaining: { protein: number; carbs: number; fat: number } }
export function macroSummary(db: DB, date: string): MacroSummary {
  const totals = dailyMacros(db, date), goals = getMacroGoals(db);
  return { date, totals, goals, remaining: { protein: goals.protein - totals.protein_g, carbs: goals.carbs - totals.carbs_g, fat: goals.fat - totals.fat_g } };
}

/* ---------- full recipes + suggestions, sized for a 1,800-cal/day diet ---------- */
export const RECIPE_DETAILS: Record<string, { ingredients: string[]; steps: string[] }> = {
  "Chicken tenders, rice & broccoli": { ingredients: ["6 oz chicken tenders", "1 cup cooked rice", "1 cup broccoli", "1 tsp oil", "salt & pepper"], steps: ["Cook the rice (or microwave a pouch).", "Bake or air-fry the tenders ~18 min at 400F until 165F inside.", "Steam the broccoli 4-5 min until bright green.", "Plate rice, tenders and broccoli; season."] },
  "Chicken fajita bowl": { ingredients: ["6 oz chicken tenders", "1 bell pepper, sliced", "1/2 onion, sliced", "3/4 cup cooked rice", "1/4 cup corn", "1 tbsp fajita seasoning", "1 tsp oil"], steps: ["Slice the chicken, pepper and onion.", "Saute the chicken in the oil ~6 min, remove.", "Saute pepper and onion 4-5 min; return chicken with the seasoning.", "Serve over rice with the corn."] },
  "Chicken parmesan with pasta": { ingredients: ["6 oz breaded chicken tenders", "1.5 cups cooked pasta", "1/2 cup marinara", "1/4 cup shredded mozzarella"], steps: ["Boil the pasta to package time.", "Bake or air-fry the breaded tenders until crisp and 165F.", "Top tenders with marinara and mozzarella; broil 2-3 min to melt.", "Serve over pasta with extra sauce."] },
  "Greek chicken with rice & tomatoes": { ingredients: ["6 oz chicken tenders", "1 cup cooked rice", "1/2 cup cherry tomatoes", "1 cup spinach", "1 tbsp lemon juice", "1 tsp olive oil", "1/2 tsp oregano"], steps: ["Toss chicken with lemon, oil, oregano and garlic; rest 10 min.", "Sear the chicken ~6 min per side until 165F.", "Cook rice; halve tomatoes and wilt the spinach in the pan.", "Plate rice, chicken, tomatoes and spinach."] },
  "Pork chop with potatoes & green beans": { ingredients: ["1 pork chop (6 oz)", "1 cup potatoes, cubed", "1 cup green beans", "1 tsp oil", "salt & pepper"], steps: ["Pat the chop dry; season.", "Sear 3-4 min per side until 145F; rest 5 min.", "Roast or microwave the potatoes; steam the green beans.", "Plate together."] },
  "Pork fried rice": { ingredients: ["5 oz pork, diced", "1.5 cups cold cooked rice", "2 eggs", "1/4 cup peas", "1/4 cup carrots", "1 tbsp soy sauce"], steps: ["Use cold day-old rice.", "Scramble the eggs in a hot oiled pan, remove.", "Stir-fry the pork, then peas and carrots, 4-5 min.", "Add rice, eggs and soy sauce; toss hot 2-3 min."] },
  "Pork stir-fry with broccoli": { ingredients: ["6 oz pork, sliced thin", "1.5 cups broccoli", "1 clove garlic", "3/4 cup cooked rice", "1 tbsp soy sauce"], steps: ["Toss the pork with a little soy and the garlic.", "Stir-fry the pork 3-4 min, remove.", "Stir-fry broccoli with a splash of water, lid on, 3 min.", "Return pork, toss, serve over rice."] },
  "Scrambled eggs & toast": { ingredients: ["3 eggs", "2 slices bread", "1 tsp butter"], steps: ["Whisk the eggs with a pinch of salt.", "Cook low and slow in the butter, stirring, until just set.", "Toast the bread; serve together."] },
  "Oatmeal with strawberries & peanut butter": { ingredients: ["1/2 cup oats", "1 cup water or milk", "1/2 cup strawberries", "1 tbsp peanut butter"], steps: ["Cook the oats with the water or milk per package.", "Stir in the peanut butter.", "Top with sliced strawberries."] },
  "Banana-oat cookies & eggs": { ingredients: ["1 banana", "1/2 cup oats", "2 eggs"], steps: ["Mash the banana with the oats; bake small spoonfuls 12-15 min at 350F.", "Scramble or fry the eggs.", "Serve the cookies alongside the eggs."] },
};

function latestFlag(db: DB, key: string): "high" | "low" | "in" | null {
  const row = db.prepare(`SELECT r.value AS value, r.ref_low AS ref_low, r.ref_high AS ref_high FROM readings r JOIN definitions d ON d.id=r.definition_id WHERE d.key=? ORDER BY r.measured_at DESC, r.id DESC LIMIT 1`).get(key) as { value: number; ref_low: number | null; ref_high: number | null } | undefined;
  if (!row) return null;
  if (row.ref_high != null && row.value > row.ref_high) return "high";
  if (row.ref_low != null && row.value < row.ref_low) return "low";
  return "in";
}
export function deriveLabSteer(db: DB): LabSteer {
  return { ldl_high: latestFlag(db, "ldl") === "high", sodium_high: latestFlag(db, "sodium") === "high", vitamin_d_low: latestFlag(db, "vitamin_d") === "low" };
}

function detailFor(m: Meal): { ingredients: string[]; steps: string[] } {
  return RECIPE_DETAILS[m.name] ?? { ingredients: m.ingredients.map(i => i.name), steps: [] };
}
function steerFilter<T extends Meal>(list: T[], steer: LabSteer): T[] {
  let r = list;
  if (steer.ldl_high) r = r.filter(m => !m.hasCheese);
  if (steer.sodium_high) r = r.filter(m => !m.highSodium);
  return r;
}
function approvedBreakfasts(db: DB): Array<Meal & { source: "library" | "yours" }> {
  const prof = getActiveProfile(db); const approved = new Set([...prof.cuisines.yes, ...prof.cuisines.lightOnly]);
  const pool = [...BREAKFASTS.map(m => ({ ...m, source: "library" as const })), ...listUserMeals(db, "breakfast").map(m => ({ ...m, source: "yours" as const }))];
  return steerFilter(pool.filter(m => approved.has(m.cuisine) && !mealBlock(db, m).blocked), deriveLabSteer(db));
}
function approvedMains(db: DB): Array<Meal & { source: "library" | "yours" }> {
  const prof = getActiveProfile(db); const approved = new Set([...prof.cuisines.yes, ...prof.cuisines.lightOnly]);
  const pool = [...MAINS.map(m => ({ ...m, source: "library" as const })), ...listUserMeals(db).filter(m => ["main", "lunch", "dinner"].includes(m.slot)).map(m => ({ ...m, source: "yours" as const }))];
  return steerFilter(pool.filter(m => approved.has(m.cuisine) && !mealBlock(db, m).blocked), deriveLabSteer(db));
}

export interface Suggestion {
  name: string; cuisine: string; protein: string; kcal: number; protein_g: number;
  ingredients: string[]; steps: string[]; source: "library" | "yours"; pctOfDay: number; note: string;
}
function toSuggestion(m: Meal & { source: "library" | "yours" }, goal: number): Suggestion {
  const d = detailFor(m); const pct = Math.round((m.kcal / goal) * 100);
  return { name: m.name, cuisine: m.cuisine, protein: m.protein, kcal: m.kcal, protein_g: m.protein_g, ingredients: d.ingredients, steps: d.steps, source: m.source, pctOfDay: pct, note: `${m.kcal} cal · ${m.protein_g} g protein · ~${pct}% of an ${goal}-cal day` };
}
// Individual full recipes, each portioned for an ~1,800-cal day.
export function suggestRecipes(db: DB, opts: { limit?: number } = {}): Suggestion[] {
  const goal = getCalorieGoal(db);
  const favSugg: Suggestion[] = listFavorites(db).map(fv => ({ name: fv.name, cuisine: "", protein: "", kcal: fv.kcal, protein_g: fv.protein_g, ingredients: [], steps: [], source: "yours", pctOfDay: Math.round((fv.kcal / goal) * 100), note: `${fv.kcal} cal · ${fv.protein_g} g protein · saved dish` }));
  const lib = [...approvedMains(db), ...approvedBreakfasts(db)].sort((a, b) => b.protein_g - a.protein_g).map(m => toSuggestion(m, goal));
  const out: Suggestion[] = []; const seen = new Set<string>();
  for (const s of [...favSugg, ...lib]) { if (seen.has(s.name)) continue; seen.add(s.name); out.push(s); if (out.length >= (opts.limit ?? 6)) break; }
  return out;
}

// A full day of recipes (breakfast + lunch + dinner) summing close to the daily goal (1,800).
export interface DayMeal extends Suggestion { slot: "breakfast" | "lunch" | "dinner" }
export interface DayPlan { goal: number; totalKcal: number; meals: DayMeal[] }
function shuffled<T>(a: T[]): T[] { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }
export function suggestDay(db: DB, opts: { shuffle?: boolean } = {}): DayPlan {
  const goal = getCalorieGoal(db);
  let bfs = approvedBreakfasts(db); let mains = approvedMains(db);
  if (opts.shuffle) { bfs = shuffled(bfs); mains = shuffled(mains); }
  const meals: DayMeal[] = [];
  if (!bfs.length || mains.length < 2) {
    for (const m of [...bfs.slice(0, 1), ...mains.slice(0, 2)]) meals.push({ ...toSuggestion(m, goal), slot: meals.length === 0 ? "breakfast" : meals.length === 1 ? "lunch" : "dinner" });
    return { goal, totalKcal: meals.reduce((a, m) => a + m.kcal, 0), meals };
  }
  const bf = bfs[0];
  const remaining = goal - bf.kcal;
  let best: [number, number] = [0, 1]; let bestDiff = Infinity;
  for (let i = 0; i < mains.length; i++) for (let j = i + 1; j < mains.length; j++) {
    const diff = Math.abs(mains[i].kcal + mains[j].kcal - remaining);
    if (diff < bestDiff) { bestDiff = diff; best = [i, j]; }
  }
  meals.push({ ...toSuggestion(bf, goal), slot: "breakfast" });
  meals.push({ ...toSuggestion(mains[best[0]], goal), slot: "lunch" });
  meals.push({ ...toSuggestion(mains[best[1]], goal), slot: "dinner" });
  return { goal, totalKcal: meals.reduce((a, m) => a + m.kcal, 0), meals };
}

/* ------------------------------------------------ faster logging (2026-09-24)
 * The owner's verdict: "entering meals doesn't work as well as it does on
 * MyFitnessPal." Three of the biggest gaps, closed here:
 *   recentFoods  — the things you actually eat, one tap to log again
 *   copyMeals    — yesterday's breakfast (he eats the same one for weeks)
 *   updateMealEntry — fix an amount after logging instead of delete-and-redo
 */
export interface FullTotals { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number; sugar_g: number; sodium_mg: number }
export interface MealRow extends FullTotals { id: number; name: string; category: string; date: string }

const NUTRIENT_KEYS: Array<[keyof FullTotals, string]> = [
  ["kcal", "calories"], ["protein_g", "protein"], ["carbs_g", "carbs"], ["fat_g", "fat"],
  ["fiber_g", "fiber"], ["sugar_g", "sugar"], ["sodium_mg", "sodium"],
];

function mealRows(db: DB, where: string, args: any[]): MealRow[] {
  const cols = NUTRIENT_KEYS.map(([k, key]) => `COALESCE(SUM(CASE WHEN d.key='${key}' THEN r.value END),0) AS ${k}`).join(", ");
  const rows = db.prepare(
    `SELECT e.id AS id, e.source AS name, LOWER(COALESCE(e.notes,'other')) AS category,
            substr(e.occurred_at,1,10) AS date, ${cols}
     FROM events e LEFT JOIN readings r ON r.event_id=e.id LEFT JOIN definitions d ON d.id=r.definition_id
     WHERE e.type='meal' AND ${where} GROUP BY e.id ORDER BY e.occurred_at DESC, e.id DESC`
  ).all(...args) as any[];
  return rows.map(r => ({ ...r, kcal: Math.round(r.kcal) }));
}

export interface RecentFood extends FullTotals { name: string; category: string; times: number; last: string }
/**
 * Foods logged before, most-eaten first. Each carries the totals from the most
 * recent time it was logged, so re-adding it is exactly one tap.
 */
export function recentFoods(db: DB, limit = 15, days = 60, asOf?: string): RecentFood[] {
  const since = new Date(Date.parse((asOf ?? "9999-12-31") + "T00:00:00Z") - days * 86400000).toISOString().slice(0, 10);
  const rows = mealRows(db, "substr(e.occurred_at,1,10) >= ?", [asOf ? since : "0000-01-01"]);
  const byName = new Map<string, RecentFood>();
  for (const r of rows) {                          // newest first
    const k = r.name.trim().toLowerCase();
    const hit = byName.get(k);
    if (hit) { hit.times++; continue; }
    const { id: _id, date, ...rest } = r;
    byName.set(k, { ...rest, times: 1, last: date });
  }
  return [...byName.values()]
    .sort((a, b) => b.times - a.times || b.last.localeCompare(a.last))
    .slice(0, limit);
}

/** Copy every entry (or one meal section) from one day to another. Returns how many. */
export function copyMeals(db: DB, from: string, to: string, category?: string): number {
  const rows = mealRows(db, "substr(e.occurred_at,1,10)=?", [from])
    .filter(r => !category || r.category === category.toLowerCase())
    .reverse();                                     // keep original order
  for (const r of rows) {
    logMeal(db, { date: to, name: r.name, category: r.category, totals: {
      kcal: r.kcal, protein_g: r.protein_g, carbs_g: r.carbs_g, fat_g: r.fat_g,
      fiber_g: r.fiber_g, sugar_g: r.sugar_g, sodium_mg: r.sodium_mg } });
  }
  return rows.length;
}

/**
 * Change an entry after logging. `scale` multiplies every nutrient (1.5 = had
 * half as much again); `totals` replaces them; name/category rename or move it.
 */
export function updateMealEntry(
  db: DB, id: number,
  patch: { scale?: number; totals?: Partial<FullTotals>; name?: string; category?: string },
): MealRow | undefined {
  const ev = db.prepare(`SELECT * FROM events WHERE id=? AND type='meal'`).get(id) as any;
  if (!ev) return undefined;
  if (patch.name) db.prepare(`UPDATE events SET source=? WHERE id=?`).run(patch.name, id);
  if (patch.category) db.prepare(`UPDATE events SET notes=? WHERE id=?`).run(patch.category, id);
  if (patch.scale != null && patch.scale > 0 && patch.scale !== 1) {
    db.prepare(`UPDATE readings SET value = value * ? WHERE event_id=?`).run(patch.scale, id);
  }
  if (patch.totals) {
    for (const [k, key] of NUTRIENT_KEYS) {
      const v = patch.totals[k];
      if (v == null) continue;
      const def = getDefinitionByKey(db, key)!;
      const upd = db.prepare(`UPDATE readings SET value=? WHERE event_id=? AND definition_id=?`).run(v, id, def.id);
      if (!upd.changes) insertReading(db, { definition_id: def.id, event_id: id, value: v, unit: "", measured_at: ev.occurred_at, ref_low: null, ref_high: null, ref_source: "log" });
    }
  }
  return mealRows(db, "e.id=?", [id])[0];
}
