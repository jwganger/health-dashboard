// "Today" morning summary: a single glance assembled from data already collected
// (Garmin, nutrition, BP, quit-smoking milestone). Insight lines are simple, local
// rules — no AI, nothing leaves the Pi. Weight is intentionally excluded (private).
import { type DB } from "../../shared/db.ts";
import { wearableLatest } from "../wearable/index.ts";
import * as cal from "../nutrition/calories.ts";
import { average as bpAverage, category as bpCategory } from "../bloodpressure/index.ts";
import { evaluateAll } from "../goals/index.ts";
import { todayLocal } from "../../shared/dates.ts";

export interface SummaryMetric { key: string; label: string; value: string }
export interface MorningSummary {
  date: string; metrics: SummaryMetric[]; insights: string[];
  /** When the Garmin puller last wrote. Surfaced so a stale card can SAY it's
   *  stale instead of quietly showing this morning's numbers all afternoon. */
  wearableUpdated: string | null;
}

const DAY = 86400000;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);

// Mean + min resting HR over the trailing 30 days (the personal baseline).
function rhrBaseline(db: DB, asOf: string): { avg: number | null; min: number | null } {
  const since = addDays(asOf, -30);
  const r = db.prepare(
    `SELECT AVG(r.value) AS avg, MIN(r.value) AS min FROM readings r
     JOIN definitions d ON d.id = r.definition_id
     WHERE d.key = 'w_resting_hr' AND substr(r.measured_at,1,10) >= ?`
  ).get(since) as { avg: number | null; min: number | null };
  return r;
}

// Consecutive recent days at-or-under the calorie goal (today excluded if not logged yet).
export function calorieStreak(db: DB, asOf: string): number {
  const goal = cal.getCalorieGoal(db);
  let streak = 0;
  for (let i = 0; i < 14; i++) {
    const consumed = cal.dayCalories(db, addDays(asOf, -i));
    if (consumed > 0 && consumed <= goal) { streak++; continue; }
    if (i === 0 && consumed === 0) continue; // today not logged yet — keep looking back
    break;
  }
  return streak;
}

const SMOKE_MILESTONES = new Set([1, 3, 7, 14, 21, 30, 60, 90, 120, 180, 270, 365, 730]);

export function morningSummary(db: DB, asOf?: string): MorningSummary {
  const date = asOf ?? todayLocal();
  const wl = wearableLatest(db);
  const m: Record<string, number> = {};
  for (const x of wl.metrics) m[x.key] = x.value;
  const metrics: SummaryMetric[] = [];
  const insights: string[] = [];
  const push = (key: string, label: string, value: string) => metrics.push({ key, label, value });

  if (m.sleep_hours != null) push("sleep", "Sleep", `${m.sleep_hours} h`);
  if (m.sleep_score != null) push("sleep_score", "Sleep score", `${m.sleep_score}`);
  if (m.resting_hr != null) push("resting_hr", "Resting HR", `${m.resting_hr} bpm`);
  if (m.body_battery != null) push("body_battery", "Body Battery", `${m.body_battery}`);
  if (m.steps != null) push("steps", "Steps", `${m.steps}`);

  // Calories remaining today (target already includes the weekly rollover).
  const ds = cal.daySummary(db, date);
  if (ds.total > 0 || ds.target) push("calories", "Calories left", `${ds.target - ds.total} cal`);

  const bpAvg = bpAverage(db, 7, date);
  if (bpAvg) push("bp", "BP (7-day avg)", `${bpAvg.systolic}/${bpAvg.diastolic}`);

  // Quit-smoking milestone (a days_since goal).
  const daysSince = evaluateAll(db, date).find(g => g.target.direction === "days_since" && g.days_since != null)?.days_since ?? null;
  if (daysSince != null) push("smoke_free", "Smoke-free", `${daysSince} days`);

  /* ---------- insight rules (only fire when the data supports them) ---------- */
  if (m.resting_hr != null) {
    const { avg, min } = rhrBaseline(db, date);
    if (min != null && m.resting_hr <= min) insights.push(`Resting HR ${m.resting_hr} — a 30-day low.`);
    else if (avg != null && m.resting_hr <= avg - 2) insights.push(`Resting HR below your recent baseline — recovering well.`);
    else if (avg != null && m.resting_hr >= avg + 4) insights.push(`Resting HR ${m.resting_hr}, up ${Math.round(m.resting_hr - avg)} vs baseline — could be stress, poor sleep, or illness.`);
  }
  if (m.sleep_hours != null) {
    if (m.sleep_hours < 6) insights.push(`Short sleep last night (${m.sleep_hours}h).`);
    else if (m.sleep_hours >= 7.5) insights.push(`Solid ${m.sleep_hours}h of sleep.`);
  }
  if (m.body_battery != null) {
    if (m.body_battery >= 70) insights.push(`Body Battery ${m.body_battery} — well recovered.`);
    else if (m.body_battery < 25) insights.push(`Low Body Battery (${m.body_battery}) — take it easy today.`);
  }
  const streak = calorieStreak(db, date);
  if (streak >= 3) insights.push(`On your calorie budget ${streak} days running.`);
  if (bpAvg) { const c = bpCategory(bpAvg.systolic, bpAvg.diastolic); if (c.level !== "normal") insights.push(`Your 7-day blood pressure average is ${c.label}.`); }
  if (daysSince != null && SMOKE_MILESTONES.has(daysSince)) insights.push(`${daysSince} days smoke-free — nice milestone.`);

  return { date, metrics, insights: insights.slice(0, 3), wearableUpdated: wl.updated };
}
