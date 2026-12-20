// Wearable module (BUILD_SPEC §4). Device: Garmin Forerunner 165. A Pi-side puller
// (scripts/garmin_pull.py, every ~20 min, 6am-11pm) reads Garmin Connect and POSTs
// metrics here; each metric maps to a DEFINITION (category 'wearable') + READINGs.
// Data is as fresh as the watch's last sync to your phone — minutes, not seconds.
import { type DB, getDefinitionByKey, insertDefinition, insertReading } from "../../shared/db.ts";

export const CAPTURED = [
  "steps", "resting_hr", "heart_rate", "hrv", "sleep_hours", "sleep_score",
  "stress", "body_battery", "spo2", "respiration", "calories", "active_calories", "distance_m",
];

// Friendly name + unit per metric key. Definition keys are namespaced "w_<key>" so
// wearable "calories" never collides with the nutrition "calories" definition.
interface WDef { name: string; unit: string }
export const WEARABLE_DEFS: Record<string, WDef> = {
  steps: { name: "Steps", unit: "steps" },
  resting_hr: { name: "Resting HR", unit: "bpm" },
  heart_rate: { name: "Heart rate", unit: "bpm" },
  hrv: { name: "HRV", unit: "ms" },
  sleep_hours: { name: "Sleep", unit: "h" },
  sleep_score: { name: "Sleep score", unit: "" },
  stress: { name: "Stress", unit: "" },
  body_battery: { name: "Body Battery", unit: "" },
  spo2: { name: "SpO2", unit: "%" },
  respiration: { name: "Respiration", unit: "rpm" },
  calories: { name: "Calories burned", unit: "kcal" },
  active_calories: { name: "Active calories", unit: "kcal" },
  distance_m: { name: "Distance", unit: "m" },
};
const defKey = (k: string) => "w_" + k;

// Ingest a batch of metrics for a date (called by the Pi puller). Append-only
// readings, so intraday values (steps climbing) form a series; latest = current.
export function ingestWearable(db: DB, date: string, metrics: Record<string, number>): number {
  let count = 0;
  for (const [k, raw] of Object.entries(metrics ?? {})) {
    const v = Number(raw);
    if (raw == null || !Number.isFinite(v)) continue;
    const def = WEARABLE_DEFS[k] ?? { name: k, unit: "" };
    const key = defKey(k);
    if (!getDefinitionByKey(db, key)) insertDefinition(db, { key, name: def.name, unit: def.unit, category: "wearable", default_low: null, default_high: null, notes: null });
    insertReading(db, { definition_id: getDefinitionByKey(db, key)!.id, event_id: null, value: v, unit: def.unit, measured_at: date, ref_low: null, ref_high: null, ref_source: "garmin" });
    count++;
  }
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  db.prepare(`INSERT INTO meta (k,v) VALUES ('wearable_updated',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).run(new Date().toISOString());
  return count;
}

export interface WearableMetric { key: string; name: string; unit: string; value: number; measured_at: string }
export interface WearableStatus { device: string; connected: boolean; updated: string | null; metrics: WearableMetric[]; note: string }
export function wearableLatest(db: DB): WearableStatus {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  const rows = db.prepare(
    `SELECT d.key AS key, d.name AS name, d.unit AS unit, r.value AS value, r.measured_at AS measured_at
     FROM definitions d
     JOIN readings r ON r.id = (SELECT r2.id FROM readings r2 WHERE r2.definition_id=d.id ORDER BY r2.measured_at DESC, r2.id DESC LIMIT 1)
     WHERE d.category='wearable' ORDER BY d.name`
  ).all() as Array<{ key: string; name: string; unit: string; value: number; measured_at: string }>;
  const updated = (db.prepare(`SELECT v FROM meta WHERE k='wearable_updated'`).get() as { v: string } | undefined)?.v ?? null;
  return {
    device: "Garmin Forerunner 165",
    connected: rows.length > 0,
    updated,
    metrics: rows.map(r => ({ key: r.key.replace(/^w_/, ""), name: r.name, unit: r.unit, value: r.value, measured_at: r.measured_at })),
    note: rows.length > 0 ? "Updated automatically from Garmin every ~20 min." : "Not connected yet — run the Garmin puller on the Pi (see docs/GARMIN.md).",
  };
}

/** A day's step total. The puller appends a climbing count every ~20 min, so the
 *  day's total is the MAX for that date — never "the latest row", which early in
 *  the morning is today's tiny running count (544 shown as "yesterday", 2026-09-29). */
export function stepsForDay(db: DB, date: string): number | null {
  const r = db.prepare(
    `SELECT MAX(r.value) AS v FROM readings r JOIN definitions d ON d.id=r.definition_id
     WHERE d.key='w_steps' AND substr(r.measured_at,1,10)=?`
  ).get(date) as { v: number | null } | undefined;
  return r?.v ?? null;
}

/** One finished day, like the "yesterday" breakdown in the Garmin app.
 *  Running totals (steps, calories, distance) → the day's MAX. Body Battery →
 *  the day's high and low. Everything else → the last reading that day. */
export interface DayBreakdown {
  date: string; steps: number | null; distance_mi: number | null; calories: number | null; active_calories: number | null;
  resting_hr: number | null; stress: number | null; sleep_hours: number | null; sleep_score: number | null;
  bb_high: number | null; bb_low: number | null;
}
export function dayBreakdown(db: DB, date: string): DayBreakdown {
  const q = (key: string, how: "MAX" | "MIN" | "LAST"): number | null => {
    const sql = how === "LAST"
      ? `SELECT r.value AS v FROM readings r JOIN definitions d ON d.id=r.definition_id
         WHERE d.key=? AND substr(r.measured_at,1,10)=? ORDER BY r.measured_at DESC, r.id DESC LIMIT 1`
      : `SELECT ${how}(r.value) AS v FROM readings r JOIN definitions d ON d.id=r.definition_id
         WHERE d.key=? AND substr(r.measured_at,1,10)=?`;
    const r = db.prepare(sql).get(defKey(key), date) as { v: number | null } | undefined;
    return r?.v ?? null;
  };
  const dist = q("distance_m", "MAX");
  return {
    date,
    steps: q("steps", "MAX"),
    distance_mi: dist != null ? Math.round((dist / 1609.344) * 100) / 100 : null,
    calories: q("calories", "MAX"),
    active_calories: q("active_calories", "MAX"),
    resting_hr: q("resting_hr", "LAST"),
    stress: q("stress", "LAST"),
    sleep_hours: q("sleep_hours", "LAST"),
    sleep_score: q("sleep_score", "LAST"),
    bb_high: q("body_battery", "MAX"),
    bb_low: q("body_battery", "MIN"),
  };
}

// Back-compat: the old stub status (no DB). Kept so nothing breaks if referenced.
export function status() {
  return { device: "Garmin Forerunner 165", connected: false, captures: CAPTURED, note: "Sync not configured." };
}
