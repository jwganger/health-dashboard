// Calorie tracking (weekly budget, Monday-start). Daily goal (default 1800) ->
// weekly budget = goal*7. Each day's target = (budget - calories already eaten
// earlier this week) / (days remaining incl. today). So any day's over/under is
// automatically spread across the rest of the week. Full day/week history.
import { type DB } from "../../shared/db.ts";

const DAY = 86400000;
const dayNum = (iso: string) => Math.floor(Date.parse(iso) / DAY);
const addDays = (iso: string, n: number) => new Date(Date.parse(iso) + n * DAY).toISOString().slice(0, 10);
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function mondayOf(iso: string): string {
  const d = new Date(iso + "T00:00:00Z");
  const dow = d.getUTCDay(); // 0=Sun..6=Sat
  d.setUTCDate(d.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
  return d.toISOString().slice(0, 10);
}

export function setCalorieGoal(db: DB, goal: number): void {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  db.prepare(`INSERT INTO meta (k,v) VALUES ('calorie_goal',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).run(String(goal));
}
export function getCalorieGoal(db: DB): number {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  const r = db.prepare(`SELECT v FROM meta WHERE k='calorie_goal'`).get() as { v: string } | undefined;
  return r ? Number(r.v) : 1800;
}

function consumedBetween(db: DB, start: string, endIncl: string): number {
  return (db.prepare(
    `SELECT COALESCE(SUM(r.value),0) AS s FROM readings r
     JOIN definitions d ON d.id=r.definition_id JOIN events e ON e.id=r.event_id
     WHERE d.key='calories' AND e.type='meal' AND substr(e.occurred_at,1,10) BETWEEN ? AND ?`
  ).get(start, endIncl) as { s: number }).s;
}
export function dayCalories(db: DB, date: string): number { return Math.round(consumedBetween(db, date, date)); }

export interface MealLine { event_id: number; name: string; kcal: number }
export function mealsForDay(db: DB, date: string): MealLine[] {
  return (db.prepare(
    `SELECT e.id AS event_id, e.source AS name,
            COALESCE(SUM(CASE WHEN d.key='calories' THEN r.value END),0) AS kcal
     FROM events e LEFT JOIN readings r ON r.event_id=e.id LEFT JOIN definitions d ON d.id=r.definition_id
     WHERE e.type='meal' AND substr(e.occurred_at,1,10)=? GROUP BY e.id ORDER BY e.id`
  ).all(date) as unknown as MealLine[]).map(m => ({ ...m, kcal: Math.round(m.kcal) }));
}

// Bank from PRIOR days THIS WEEK that were actually LOGGED: sum(goal - consumed).
// Days you never logged don't count, so skipping a day no longer inflates the
// budget for later days (a day with nothing logged just isn't part of the rollover).
function bankedBefore(db: DB, date: string): number {
  const goal = getCalorieGoal(db);
  const wk = mondayOf(date);
  const idx = dayNum(date) - dayNum(wk);
  let bank = 0;
  for (let i = 0; i < idx; i++) {
    const consumed = dayCalories(db, addDays(wk, i));
    if (consumed > 0) bank += goal - consumed; // only days with entries
  }
  return bank;
}
// Target for one day = daily goal + the banked surplus/deficit from logged days,
// spread across the days remaining in the week (incl. today). No prior logs => goal.
export function adjustedTarget(db: DB, date: string): number {
  const goal = getCalorieGoal(db);
  const idx = dayNum(date) - dayNum(mondayOf(date));
  return Math.round(goal + bankedBefore(db, date) / (7 - idx));
}

export interface DaySummary { date: string; weekStart: string; goal: number; meals: MealLine[]; total: number; target: number; delta: number }
export function daySummary(db: DB, date: string): DaySummary {
  const meals = mealsForDay(db, date);
  const total = meals.reduce((a, m) => a + m.kcal, 0);
  const target = adjustedTarget(db, date);
  return { date, weekStart: mondayOf(date), goal: getCalorieGoal(db), meals, total, target, delta: total - target };
}

export interface WeekDay { date: string; day: string; consumed: number; target: number; delta: number }
export interface WeekSummary { weekStart: string; goal: number; budget: number; days: WeekDay[]; weekTotal: number; remaining: number }
export function weekSummary(db: DB, anyDate: string): WeekSummary {
  const goal = getCalorieGoal(db), budget = goal * 7, wk = mondayOf(anyDate);
  const days: WeekDay[] = []; let weekTotal = 0;
  for (let i = 0; i < 7; i++) {
    const date = addDays(wk, i);
    const consumed = dayCalories(db, date);
    const target = adjustedTarget(db, date); // banks only from logged prior days
    days.push({ date, day: DOW[i], consumed, target, delta: consumed - target });
    weekTotal += consumed;
  }
  return { weekStart: wk, goal, budget, days, weekTotal, remaining: budget - weekTotal };
}


/* ---------- cheat day: earned = you can eat MORE than the daily goal ---------- */
export interface CheatStatus {
  date: string; goal: number;
  allowanceToday: number;  // most you can eat this day, week still on budget (= goal + banked)
  extraOverGoal: number;   // allowance - goal: your cheat room (<= 0 means not earned)
  bankedSoFar: number;     // cumulative under(+)/over(-) before this day, this week
  earned: boolean;         // can you eat MORE than the daily goal today?
  needToEven: number;      // if over for the week, calories to bank to get back to even
  message: string;
}
export function cheatStatus(db: DB, date: string): CheatStatus {
  const goal = getCalorieGoal(db);
  const banked = Math.round(bankedBefore(db, date)); // logged days only
  const allowance = goal + banked;  // most you can eat today and stay on the week's budget
  const extra = banked;             // = allowance - goal
  const earned = extra > 0;
  const needToEven = banked < 0 ? -banked : 0;
  const message = earned
    ? `Cheat day earned — eat up to ${allowance.toLocaleString()} today, ${extra.toLocaleString()} over your ${goal.toLocaleString()}.`
    : banked === 0
      ? `Not earned — you're exactly on budget. Eat under ${goal.toLocaleString()} on a day to start banking a cheat day.`
      : `Not earned — you're ${needToEven.toLocaleString()} over this week. Get back to even, then bank extra, to earn a cheat day.`;
  return { date, goal, allowanceToday: allowance, extraOverGoal: extra, bankedSoFar: banked, earned, needToEven, message };
}
