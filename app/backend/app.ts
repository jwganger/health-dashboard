// Backend HTTP API (BUILD_SPEC §2.1). Node built-in http (no framework deps).
// Serves the web UI (app/frontend/index.html) and a JSON API over the modules.
import http from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { DB } from "../shared/db.ts";
import * as bw from "../modules/bloodwork/index.ts";
import * as goals from "../modules/goals/index.ts";
import * as meds from "../modules/meds-supplements/index.ts";
import * as nut from "../modules/nutrition/index.ts";
import * as wearable from "../modules/wearable/index.ts";
import * as genome from "../modules/genome/index.ts";
import * as trends from "../modules/trends/index.ts";
import * as photos from "../modules/photos/index.ts";
import * as body from "../modules/body/index.ts";
import * as bp from "../modules/bloodpressure/index.ts";
import * as summary from "../modules/summary/index.ts";
import * as smoking from "../modules/smoking/index.ts";
import * as projection from "../modules/projection/index.ts";
import * as labtargets from "../modules/labtargets/index.ts";
import * as doctorsummary from "../modules/doctorsummary/index.ts";
import * as weekly from "../modules/weekly/index.ts";
import * as pantry from "../modules/pantry/index.ts";
import * as voice from "../modules/pantry/voice.ts";
import * as walmart from "../modules/pantry/walmart.ts";
import * as exercise from "../modules/exercise/index.ts";
import * as guidance from "../modules/guidance/index.ts";
import * as gexp from "../modules/guidance/experiments.ts";
import * as gnotify from "../modules/guidance/notify.ts";
import { loadStarter, type StarterData } from "../shared/starter.ts";
import * as cal from "../modules/nutrition/calories.ts";
import * as foods from "../modules/nutrition/foods.ts";
import * as feed from "../modules/nutrition/recipefeed.ts";
import type { Profile } from "../modules/nutrition/profile.ts";
import { todayLocal, addDays } from "../shared/dates.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PAGE = readFileSync(join(__dirname, "../frontend/index.html"), "utf8");
const today = () => todayLocal();
// Changes every time the service restarts (i.e. every deploy). The page watches
// it via /api/pulse and reloads itself, so an auto-deploy shows up without a
// manual hard-refresh.
const BOOTED_AT = new Date().toISOString();

// Seed definitions/tables every boot (idempotent).
type FullStarter = StarterData & {
  blocks?: Array<{ type: "meal" | "ingredient"; target: string; mode?: "absolute" | "not_noticeable" }>;
  userMeals?: nut.UserMealInput[];
  currentBreakfast?: string;
  calorieGoal?: number;
  macroGoals?: { protein?: number; carbs?: number; fat?: number };
};
export function bootstrap(db: DB, starter?: FullStarter, activeProfile?: Profile | null): void {
  bw.seedPanels(db); nut.initNutrition(db); pantry.initPantry(db); exercise.initExercise(db); guidance.initGuidance(db); feed.initRecipeFeed(db);
  // Per-person planner profile (config/profile.json). Set every boot so editing
  // the profile and restarting takes effect. Absent → planner uses OWNER_PROFILE.
  if (activeProfile) nut.setActiveProfile(db, activeProfile);
  if (starter) {
    const res = loadStarter(db, starter);
    if (res.applied) {
      for (const b of starter.blocks ?? []) nut.block(db, b);
      for (const mm of starter.userMeals ?? []) nut.addUserMeal(db, mm);
      if (starter.currentBreakfast) nut.setCurrentBreakfast(db, starter.currentBreakfast);
      if (starter.calorieGoal) cal.setCalorieGoal(db, starter.calorieGoal);
      if (starter.macroGoals) nut.setMacroGoals(db, starter.macroGoals);
    }
  }
}

function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise(resolve => { let d = ""; req.on("data", c => (d += c)); req.on("end", () => { try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); } }); });
}

export function createServer(db: DB): http.Server {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const p = url.pathname, m = req.method ?? "GET";
    const json = (o: unknown, code = 200) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
    try {
      // no-store: the UI is a single HTML file that changes on every deploy. Without
      // this the browser serves a cached copy and the deploy silently appears not to
      // have worked — which is exactly what happened on 2026-08-13.
      if (m === "GET" && p === "/") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store, must-revalidate", "pragma": "no-cache" });
        return res.end(PAGE);
      }
      if (p === "/api/health") return json({ ok: true });
      // Printable doctor-visit summary (open in a tab, then Print / Save as PDF).
      if (p === "/print/summary" && m === "GET") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        return res.end(doctorsummary.doctorSummaryHtml(doctorsummary.doctorSummary(db)));
      }
      if (p === "/api/weekly") return json(weekly.weeklyCheckin(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/bloodwork/draws" && m === "GET") return json(bw.listDraws(db));
      if (p === "/api/bloodwork/draws" && m === "POST") return json({ id: bw.logDraw(db, await readBody(req)) }, 201);
      if (p === "/api/bloodwork/usual") return json(bw.usualMarkers(db));
      if (p === "/api/bloodwork/panels") return json(bw.STANDARD_PANELS);
      if (p === "/api/bloodwork/draw") return json(bw.getDraw(db, Number(url.searchParams.get("id"))) ?? { error: "not found" });
      if (p === "/api/bloodwork/marker") return json(bw.markerHistory(db, url.searchParams.get("key") ?? "") ?? { error: "not found" });
      if (p === "/api/goals") return json(goals.evaluateAll(db, today()));
      if (p === "/api/weight" && m === "POST") { goals.setWeight(db, Number((await readBody(req)).value)); return json(goals.evaluateAll(db, today())); }
      if (p === "/api/weight/goal" && m === "POST") { goals.setGoalWeight(db, Number((await readBody(req)).value)); return json(goals.evaluateAll(db, today())); }
      if (p === "/api/weight/stats") return json(goals.weightStats(db));
      if (p === "/api/meds" && m === "GET") return json({ current: meds.current(db, today()), history: meds.history(db) });
      if (p === "/api/meds" && m === "POST") { const b = await readBody(req); return json({ id: (b.kind === "supplement" ? meds.addSupplement : meds.addMed)(db, b) }, 201); }
      if (p === "/api/meds/stop" && m === "POST") { meds.stop(db, Number((await readBody(req)).id), today()); return json({ ok: true }); }
      if (p === "/api/supplements/suggestions") return json(meds.suggestFromLabs(db, today()));
      if (p === "/api/nutrition/today") return json(nut.dailyTotals(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/nutrition/diary") return json(nut.diaryForDay(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/nutrition/meal" && m === "POST") return json({ id: nut.logMeal(db, await readBody(req)) }, 201);
      // Faster logging (2026-09-24): recent foods, copy a day/meal, edit after logging.
      if (p === "/api/nutrition/recent") return json(nut.recentFoods(db, Number(url.searchParams.get("limit") ?? 15), 60, today()));
      if (p === "/api/nutrition/copy" && m === "POST") { const b = await readBody(req); return json({ copied: nut.copyMeals(db, String(b.from), String(b.to), b.category || undefined) }); }
      if (p === "/api/nutrition/meal/update" && m === "POST") { const b = await readBody(req); const r = nut.updateMealEntry(db, Number(b.id), b); return r ? json(r) : json({ error: "not found" }, 404); }
      if (p === "/api/nutrition/meal/delete" && m === "POST") { nut.deleteMealEntry(db, Number((await readBody(req)).id)); return json({ ok: true }); }
      if (p === "/api/nutrition/favorites" && m === "GET") return json(nut.listFavorites(db));
      if (p === "/api/nutrition/favorites" && m === "POST") return json({ id: nut.addFavorite(db, await readBody(req)) }, 201);
      if (p === "/api/nutrition/favorites/delete" && m === "POST") { nut.deleteFavorite(db, Number((await readBody(req)).id)); return json({ ok: true }); }
      if (p === "/api/nutrition/suggestions") return json(nut.suggestRecipes(db, { limit: Number(url.searchParams.get("limit") ?? 6) }));
      if (p === "/api/nutrition/day-plan") return json(nut.suggestDay(db, { shuffle: url.searchParams.get("shuffle") === "1" }));
      if (p === "/api/nutrition/plan") return json(nut.planWeek(db, { weekStart: url.searchParams.get("weekStart") ?? today() }));
      if (p === "/api/nutrition/meals" && m === "GET") return json(nut.listUserMeals(db));
      if (p === "/api/nutrition/meals" && m === "POST") return json({ id: nut.addUserMeal(db, await readBody(req)) }, 201);
      if (p === "/api/nutrition/breakfast" && m === "POST") { nut.setCurrentBreakfast(db, (await readBody(req)).name); return json({ current: nut.getCurrentBreakfast(db) }); }
      if (p === "/api/nutrition/breakfast" && m === "GET") return json({ current: nut.getCurrentBreakfast(db) });
      if (p === "/api/nutrition/macros") return json(nut.macroSummary(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/nutrition/lab-targets") return json(labtargets.labTargets(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/nutrition/macro-goals" && m === "GET") return json(nut.getMacroGoals(db));
      if (p === "/api/nutrition/macro-goals" && m === "POST") { nut.setMacroGoals(db, await readBody(req)); return json(nut.getMacroGoals(db)); }
      if (p === "/api/foods/search") return json(await foods.searchFoods(url.searchParams.get("q") ?? "", { usdaApiKey: process.env.USDA_FDC_API_KEY }));
      if (p === "/api/foods/barcode") return json(await foods.lookupBarcode(url.searchParams.get("code") ?? ""));
      if (p === "/api/calories/day") return json(cal.daySummary(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/calories/week") return json(cal.weekSummary(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/calories/goal" && m === "GET") return json({ goal: cal.getCalorieGoal(db) });
      if (p === "/api/calories/goal" && m === "POST") { cal.setCalorieGoal(db, Number((await readBody(req)).goal)); return json({ goal: cal.getCalorieGoal(db) }); }
      if (p === "/api/calories/cheat") return json(cal.cheatStatus(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/wearable" && m === "GET") return json(wearable.wearableLatest(db));
      if (p === "/api/wearable/day") return json(wearable.dayBreakdown(db, url.searchParams.get("date") ?? addDays(today(), -1)));
      /* Diagnostic for "my steps don't match the Garmin app". Shows the Pi's own
         clock and timezone (a Pi on UTC rolls over to tomorrow in the evening,
         which makes the dashboard show a near-empty new day while the phone
         still shows the full one), plus the raw per-day step rows and how many
         readings each day holds. Compare the `total` column against the app. */
      if (p === "/api/wearable/steps-debug") {
        const days = db.prepare(
          `SELECT substr(r.measured_at,1,10) AS date, MAX(r.value) AS total,
                  MIN(r.value) AS first_seen, COUNT(*) AS readings, MAX(r.id) AS last_id
           FROM readings r JOIN definitions d ON d.id=r.definition_id
           WHERE d.key='w_steps' GROUP BY date ORDER BY date DESC LIMIT 10`
        ).all();
        const now = new Date();
        return json({
          piClock: now.toString(),
          piDateUsedByPuller: now.toISOString().slice(0, 10),
          piTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          piUtcOffsetMinutes: -now.getTimezoneOffset(),
          note: "If piTimezone is UTC but you're in US Central, the puller asks Garmin for tomorrow's date from ~7pm your time, and the dashboard shows that near-empty day.",
          days,
        });
      }
      if (p === "/api/wearable/ingest" && m === "POST") { const b = await readBody(req); return json({ ingested: wearable.ingestWearable(db, b.date ?? today(), b.metrics ?? {}) }, 201); }
      if (p === "/api/body" && m === "GET") return json(body.bodyLatest(db));
      if (p === "/api/body/ingest" && m === "POST") { const b = await readBody(req); return json({ ingested: body.ingestBody(db, b.date ?? today(), b.metrics ?? {}) }, 201); }
      if (p === "/api/bp" && m === "GET") return json(bp.summary(db));
      if (p === "/api/bp" && m === "POST") return json({ id: bp.addReading(db, await readBody(req)) }, 201);
      if (p === "/api/bp/delete" && m === "POST") { bp.deleteReading(db, Number((await readBody(req)).id)); return json({ ok: true }); }
      if (p === "/api/summary" && m === "GET") return json(summary.morningSummary(db));
      if (p === "/api/smoking" && m === "GET") return json(smoking.status(db));
      if (p === "/api/smoking" && m === "POST") { smoking.setSettings(db, await readBody(req)); return json(smoking.status(db)); }
      // Pause keeps the history and hides the tracker; it never deletes a quit record.
      if (p === "/api/smoking/pause" && m === "POST") { const b = await readBody(req); const r = smoking.pause(db, { on: b.on, note: b.note }); return json({ ...r, status: smoking.status(db) }); }
      if (p === "/api/smoking/resume" && m === "POST") { smoking.resume(db, (await readBody(req)).quitDate); return json(smoking.status(db)); }
      if (p === "/api/smoking/attempts") return json(smoking.listAttempts(db));
      if (p === "/api/projection" && m === "GET") return json(projection.project(db));
      if (p === "/api/projection" && m === "POST") { projection.setProjSettings(db, await readBody(req)); return json(projection.project(db)); }
      if (p === "/api/trends") return json(trends.trends(db, Number(url.searchParams.get("days") ?? 30)));
      if (p === "/api/photos" && m === "GET") return json(photos.listPhotos(db));
      if (p === "/api/photos" && m === "POST") { try { return json({ id: photos.addPhoto(db, await readBody(req)) }, 201); } catch (e) { return json({ error: String((e as Error).message ?? e) }, 400); } }
      if (p === "/api/photos/delete" && m === "POST") { photos.deletePhoto(db, Number((await readBody(req)).id)); return json({ ok: true }); }
      if (p.startsWith("/api/photos/") && m === "GET") {
        const ph = photos.getPhoto(db, Number(p.slice("/api/photos/".length)));
        if (!ph) return json({ error: "not found" }, 404);
        res.writeHead(200, { "content-type": ph.mime, "cache-control": "no-store" });
        return res.end(Buffer.from(ph.bytes));
      }
      /* ---- Pantry (docs/PANTRY_SPEC.md). Kept as a self-contained surface so a
             second install can call it remotely over Tailscale (SPEC §1.14). ---- */
      if (p === "/api/pantry/summary") return json(pantry.summary(db));
      if (p === "/api/pantry/items" && m === "GET") return json(pantry.listItems(db, {
        location: (url.searchParams.get("location") as pantry.Location) ?? undefined,
        tier: (url.searchParams.get("tier") as pantry.Tier) ?? undefined,
        category: url.searchParams.get("category") ?? undefined,
      }));
      if (p === "/api/pantry/items" && m === "POST") { const b = await readBody(req); return json({ id: pantry.upsertItem(db, b) }, 201); }
      if (p === "/api/pantry/items/update" && m === "POST") { const b = await readBody(req); pantry.updateItem(db, Number(b.id), b); return json(pantry.itemView(db, Number(b.id)) ?? { error: "not found" }); }
      if (p === "/api/pantry/items/delete" && m === "POST") { pantry.deleteItem(db, Number((await readBody(req)).id)); return json({ ok: true }); }
      if (p === "/api/pantry/item") { const v = pantry.itemView(db, Number(url.searchParams.get("id"))); return json(v ?? { error: "not found" }, v ? 200 : 404); }
      if (p === "/api/pantry/lots") return json(pantry.lotsForItem(db, Number(url.searchParams.get("itemId"))));
      if (p === "/api/pantry/acquire" && m === "POST") { const b = await readBody(req); return json({ lotId: pantry.acquire(db, b) }, 201); }
      // "This pack had eleven" — the chicken-tender case (SPEC §1.2).
      if (p === "/api/pantry/open-pack" && m === "POST") { const b = await readBody(req); return json({ unitCost: pantry.openPack(db, Number(b.lotId), Number(b.count), b.person) }); }
      if (p === "/api/pantry/sealed") return json(pantry.sealedLots(db));
      if (p === "/api/pantry/consume" && m === "POST") return json(pantry.consume(db, await readBody(req)));
      if (p === "/api/pantry/discard" && m === "POST") return json(pantry.discard(db, await readBody(req)));
      if (p === "/api/pantry/adjust" && m === "POST") return json(pantry.adjust(db, await readBody(req)));
      if (p === "/api/pantry/staple" && m === "POST") { const b = await readBody(req); pantry.setStapleState(db, Number(b.itemId), b.state, b.person); return json(pantry.itemView(db, Number(b.itemId))); }
      if (p === "/api/pantry/waste") return json(pantry.wasteSummary(db, { from: url.searchParams.get("from") ?? undefined, to: url.searchParams.get("to") ?? undefined }));
      if (p === "/api/pantry/waste.csv") {
        const csv = pantry.wasteCsv(db, { from: url.searchParams.get("from") ?? undefined, to: url.searchParams.get("to") ?? undefined });
        res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="pantry-waste.csv"` });
        return res.end(csv);
      }
      if (p === "/api/pantry/meal-cost") return json(pantry.mealCost(db, Number(url.searchParams.get("mealEventId"))));
      if (p === "/api/pantry/shopping-list") return json(pantry.shoppingList(db));
      // Walmart order text (pasted, or posted by scripts/walmart_pull.py) → approval queue.
      if (p === "/api/pantry/orders/import" && m === "POST") { const b = await readBody(req); return json(walmart.importWalmartOrder(db, String(b.text ?? ""), b.source === "email" ? "email" : "paste")); }
      if (p === "/api/pantry/orders" && m === "GET") return json(pantry.listPendingOrders(db));
      if (p === "/api/pantry/orders" && m === "POST") return json({ id: pantry.createPendingOrder(db, await readBody(req)) }, 201);
      if (p === "/api/pantry/orders/line" && m === "POST") { const b = await readBody(req); pantry.setLineAccepted(db, Number(b.lineId), !!b.accepted); return json({ ok: true }); }
      if (p === "/api/pantry/orders/approve" && m === "POST") { const b = await readBody(req); return json(pantry.approveOrder(db, Number(b.orderId), { overrides: b.overrides, person: b.person })); }
      if (p === "/api/pantry/orders/dismiss" && m === "POST") { pantry.dismissOrder(db, Number((await readBody(req)).orderId)); return json({ ok: true }); }
      /* ---- Scan-to-stock: one call from a Siri Shortcut's barcode scanner, or
             from the Pantry page. Looks the code up in Open Food Facts, creates
             the item if it's new, and puts stock on the shelf (SPEC §1.5). ---- */
      if (p === "/api/pantry/scan" && m === "POST") {
        const b = await readBody(req);
        const code = String(b.barcode ?? "").trim();
        if (!code) return json({ ok: false, spoken: "I didn't get a barcode.", error: "barcode required" }, 400);
        let itemId = pantry.findItemByBarcode(db, code)?.id;
        let name = b.name as string | undefined;
        if (!itemId) {
          const food = b.name ? null : await foods.lookupBarcode(code).catch(() => null);
          if (!food && !b.name) return json({ ok: false, spoken: "I couldn't find that barcode. Add it by hand.", error: "not found" }, 404);
          name = (b.name as string) ?? (food!.brand ? `${food!.brand} ${food!.name}` : food!.name);
          itemId = pantry.upsertItem(db, {
            name: name!, barcode: code, brand: food?.brand ?? null,
            tier: b.tier ?? "counted", unit: b.unit ?? "each",
            location: b.location ?? "pantry", category: b.category ?? "other",
            pack_based: !!b.packBased, est_unit_cost: Number(b.unitCost ?? 0),
            kcal: food?.kcal, protein_g: food?.protein_g, carbs_g: food?.carbs_g,
            fat_g: food?.fat_g, fiber_g: food?.fiber_g, sugar_g: food?.sugar_g, sodium_mg: food?.sodium_mg,
            person: b.person,
          });
        }
        const item = pantry.getItem(db, itemId)!;
        const qty = Number(b.qty ?? 1);
        if (item.tier === "counted") {
          pantry.acquire(db, {
            itemId, source: "scan", person: b.person,
            qty: item.pack_based ? undefined : qty,
            unitCost: item.pack_based ? undefined : Number(b.unitCost ?? item.est_unit_cost ?? 0),
            packCost: Number(b.unitCost ?? item.est_unit_cost ?? 0) * qty,
            sealed: item.pack_based === 1,
          });
        } else {
          pantry.setStapleState(db, itemId, "have", b.person);
        }
        const view = pantry.itemView(db, itemId)!;
        return json({ ok: true, spoken: `Added ${item.name}. ${view.status}.`, item: view }, 201);
      }
      /* ---- Voice: one spoken sentence in, one spoken sentence back. Used by the
             Siri Shortcuts and by the mic button on the Pantry page.
             VOICE_TOKEN in config/.env is OPTIONAL and enforced only when set —
             the rest of this app has no auth either and is reachable on the
             tailnet only, so requiring a token here would be friction without a
             matching threat. Set it if the Pi is ever exposed more widely. ---- */
      if (p === "/api/voice" && m === "POST") {
        const b = await readBody(req);
        const want = process.env.VOICE_TOKEN;
        if (want) {
          const got = (req.headers["x-voice-token"] as string | undefined) ?? b.token;
          if (got !== want) return json({ ok: false, spoken: "That wasn't authorized.", error: "bad token" }, 401);
        }
        return json(voice.runCommand(db, String(b.text ?? ""), b.person));
      }
      /* ---- Recipe feed: real recipes that change, filtered to his numbers. --- */
      if (p.startsWith("/api/recipes/")) {
        const key = process.env.SPOONACULAR_API_KEY;
        // Targets come from the same places the Nutrition page uses, so the
        // recipes obey the sugar cap and fibre floor his bloodwork set.
        const lt = labtargets.labTargets(db, today());
        const sugarCap = lt.targets.find(t => t.key === "sugar")?.target;
        const fiberFloor = lt.targets.find(t => t.key === "fiber")?.target;
        const perMeal = Math.round(cal.getCalorieGoal(db) / 3);

        if (p === "/api/recipes/status") return json(feed.feedStatus(db, key));
        if (p === "/api/recipes/feed") {
          // Auto-top-up when stale, but never block the page on the network.
          if (key && feed.feedStatus(db, key).stale) {
            await feed.refreshFeed(db, { apiKey: key, maxCalories: perMeal, maxSugar: sugarCap, minFiber: fiberFloor ? Math.round(fiberFloor / 3) : undefined }).catch(() => null);
          }
          return json({
            status: feed.feedStatus(db, key),
            recipes: feed.pickRecipes(db, Number(url.searchParams.get("limit") ?? 6)),
            targets: { maxCaloriesPerMeal: perMeal, maxSugar: sugarCap ?? null, minFiber: fiberFloor ?? null },
          });
        }
        if (p === "/api/recipes/refresh" && m === "POST") {
          return json(await feed.refreshFeed(db, {
            apiKey: key, force: true, maxCalories: perMeal, maxSugar: sugarCap,
            minFiber: fiberFloor ? Math.round(fiberFloor / 3) : undefined,
          }));
        }
        if (p === "/api/recipes/like" && m === "POST") { const b = await readBody(req); feed.setLiked(db, Number(b.id), !!b.liked); return json({ ok: true }); }
        if (p === "/api/recipes/log" && m === "POST") {
          const b = await readBody(req);
          const r = feed.getRecipe(db, Number(b.id));
          if (!r) return json({ error: "not found" }, 404);
          const id = nut.logMeal(db, {
            date: b.date ?? today(), name: r.title, category: b.category ?? "dinner",
            totals: { kcal: Math.round(r.kcal), protein_g: Math.round(r.protein_g), carbs_g: Math.round(r.carbs_g),
                      fat_g: Math.round(r.fat_g), fiber_g: Math.round(r.fiber_g), sugar_g: Math.round(r.sugar_g) },
          });
          return json({ id }, 201);
        }
      }
      /* ---- Exercise: the living-room routine (docs/EXERCISE_SPEC.md). ------- */
      if (p === "/api/exercise" && m === "GET") return json(exercise.summary(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/exercise/today") return json(exercise.todayView(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/exercise/plan") return json({ plan: exercise.PLAN, rules: exercise.RULES, week: exercise.currentWeek(db) });
      if (p === "/api/exercise/log" && m === "POST") return json(exercise.logSession(db, await readBody(req)), 201);
      if (p === "/api/exercise/history") return json(exercise.history(db, Number(url.searchParams.get("limit") ?? 30)));
      if (p === "/api/exercise/steps") return json(exercise.stepTarget(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/exercise/week" && m === "POST") { exercise.setWeek(db, Number((await readBody(req)).week)); return json({ week: exercise.currentWeek(db) }); }
      // Restart the plan. Old sessions stay in the table; they just stop counting.
      if (p === "/api/exercise/reset" && m === "POST") { const b = await readBody(req); return json({ ...exercise.resetPlan(db, { startOn: b.startOn }), summary: exercise.summary(db) }); }
      /* ---- Guidance: the coach layer (docs/GUIDANCE_SPEC.md). ---------------- */
      if (p === "/api/guidance/brief") return json(guidance.brief(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/guidance/react") return json(guidance.react(db, { date: url.searchParams.get("date") ?? today() }));
      if (p === "/api/guidance/direction") return json(guidance.direction(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/guidance/drift") return json(guidance.drift(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/guidance/recommendations") return json(guidance.recommendations(db));
      if (p === "/api/guidance/evaluate") return json(guidance.evaluate(db, url.searchParams.get("q") ?? ""));
      if (p === "/api/guidance/derived") return json(guidance.derived(db));
      if (p === "/api/guidance/percentiles") return json(guidance.percentiles(db));
      if (p === "/api/guidance/ask-next") return json(guidance.askNext(db));
      if (p === "/api/guidance/optimal") return json(guidance.OPTIMAL);
      if (p === "/api/guidance/critical") return json(guidance.criticalValues(db));
      if (p === "/api/guidance/adaptive") return json(guidance.adaptiveTarget(db, Number(url.searchParams.get("days") ?? 28), url.searchParams.get("date") ?? today()));
      if (p === "/api/guidance/stack") return json(guidance.myStack(db));
      if (p === "/api/guidance/library") return json(guidance.LIBRARY.map(iv => ({ ...iv, stars: guidance.stars(iv) })));
      // Experiments — every recommendation becomes a testable experiment.
      if (p === "/api/guidance/experiments" && m === "GET") return json(gexp.list(db, (url.searchParams.get("status") as any) ?? undefined));
      if (p === "/api/guidance/experiments" && m === "POST") { const b = await readBody(req); return json({ id: gexp.start(db, b) }, 201); }
      if (p === "/api/guidance/experiments/stop" && m === "POST") { const b = await readBody(req); gexp.stop(db, Number(b.id), String(b.reason ?? "stopped"), b.stoppedAt); return json({ ok: true }); }
      if (p === "/api/guidance/experiments/judge") return json(gexp.judge(db, Number(url.searchParams.get("id"))));
      if (p === "/api/guidance/experiments/complete" && m === "POST") return json(gexp.complete(db, Number((await readBody(req)).id)));
      if (p === "/api/guidance/experiments/due") return json(gexp.due(db, url.searchParams.get("date") ?? today()));
      if (p === "/api/guidance/stopped-log") return json(gexp.stoppedLog(db));
      // Notifications — capped at a couple a day in the queue itself.
      if (p === "/api/guidance/notifications" && m === "GET") return json(gnotify.recent(db, Number(url.searchParams.get("limit") ?? 20)));
      if (p === "/api/guidance/notifications/compose" && m === "POST") return json(gnotify.composeDaily(db, (await readBody(req)).date ?? today()));
      if (p === "/api/guidance/notifications/deliver" && m === "POST") return json(await gnotify.deliver(db));
      if (p === "/api/guidance/notifications/read" && m === "POST") { gnotify.markRead(db, Number((await readBody(req)).id)); return json({ ok: true }); }
      // Cheap change-detector so the page can refresh itself without polling everything.
      if (p === "/api/pulse") {
        // The version includes the Garmin puller's timestamp, not just row
        // counts: a pull that rewrites the same day must still invalidate the
        // page, or the dashboard silently shows this morning's step count all
        // afternoon while the Wearable page (which fetches fresh) shows the
        // real one. That mismatch was reported on 2026-08-23.
        const row = db.prepare(
          `SELECT (SELECT COUNT(*) FROM events) AS e, (SELECT COUNT(*) FROM readings) AS r,
                  (SELECT COUNT(*) FROM notifications WHERE read_at IS NULL) AS n,
                  (SELECT v FROM meta WHERE k='wearable_updated') AS w`
        ).get() as { e: number; r: number; n: number; w: string | null };
        return json({ version: `${row.e}.${row.r}.${row.w ?? ""}`, unread: row.n, wearableUpdated: row.w, bootedAt: BOOTED_AT });
      }
      if (p === "/api/genome") return json(genome.status());
      json({ error: "not found", path: p }, 404);
    } catch (e) { json({ error: String(e) }, 500); }
  });
}
