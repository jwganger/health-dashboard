// Body-composition module. The Garmin Index S2 smart scale syncs fat/muscle/water/
// bone/BMI to Garmin Connect; the Pi puller (scripts/garmin_pull.py) reads them and
// POSTs here. Each metric maps to a DEFINITION (category 'body') + append-only
// READINGs, so the latest reading is "current" and the series drives trends.
// These are body stats (private), kept off the main dashboard like weight.
import { type DB, getDefinitionByKey, insertDefinition, insertReading } from "../../shared/db.ts";

interface BDef { name: string; unit: string }
// Definition keys are namespaced "body_<key>" so they never collide with weight or
// wearable definitions. Masses are stored in lb (the puller converts from Garmin's grams).
export const BODY_DEFS: Record<string, BDef> = {
  body_fat: { name: "Body fat", unit: "%" },
  skeletal_muscle: { name: "Muscle mass", unit: "lb" },
  body_water: { name: "Body water", unit: "%" },
  bone_mass: { name: "Bone mass", unit: "lb" },
  bmi: { name: "BMI", unit: "" },
};
const defKey = (k: string) => "body_" + k;

// Scale weigh-in -> the main weight stream. One garmin-sourced reading per day,
// replaced on each pull, so the 20-minute polling doesn't pile up duplicate weigh-ins
// (and a manual weigh-in on another day is left alone).
function upsertScaleWeight(db: DB, date: string, lb: number): void {
  if (!getDefinitionByKey(db, "weight")) insertDefinition(db, { key: "weight", name: "Weight", unit: "lb", category: "body", default_low: null, default_high: null, notes: null });
  const id = getDefinitionByKey(db, "weight")!.id;
  db.prepare(`DELETE FROM readings WHERE definition_id=? AND substr(measured_at,1,10)=? AND ref_source='garmin'`).run(id, date);
  insertReading(db, { definition_id: id, event_id: null, value: lb, unit: "lb", measured_at: date, ref_low: null, ref_high: null, ref_source: "garmin" });
}

// Ingest a batch of body metrics for a date (called by the Pi puller). The scale's
// `weight` routes to the weight stream; the rest become body-composition readings.
// Idempotent per day: re-ingesting the same date replaces that day's values.
export function ingestBody(db: DB, date: string, metrics: Record<string, number>): number {
  const m = metrics ?? {};
  let count = 0;
  if (m.weight != null && Number.isFinite(Number(m.weight))) { upsertScaleWeight(db, date, Number(m.weight)); count++; }
  for (const [k, raw] of Object.entries(m)) {
    if (k === "weight") continue;
    const v = Number(raw);
    if (raw == null || !Number.isFinite(v)) continue;
    const def = BODY_DEFS[k] ?? { name: k, unit: "" };
    const key = defKey(k);
    if (!getDefinitionByKey(db, key)) insertDefinition(db, { key, name: def.name, unit: def.unit, category: "body_comp", default_low: null, default_high: null, notes: null });
    const id = getDefinitionByKey(db, key)!.id;
    db.prepare(`DELETE FROM readings WHERE definition_id=? AND substr(measured_at,1,10)=?`).run(id, date); // one per day
    insertReading(db, { definition_id: id, event_id: null, value: v, unit: def.unit, measured_at: date, ref_low: null, ref_high: null, ref_source: "garmin" });
    count++;
  }
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  db.prepare(`INSERT INTO meta (k,v) VALUES ('body_updated',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).run(new Date().toISOString());
  return count;
}

export interface BodyMetric { key: string; name: string; unit: string; value: number; measured_at: string }
export interface BodyStatus { connected: boolean; updated: string | null; metrics: BodyMetric[]; note: string }
// Latest value per body-composition metric, ordered for display (fat, muscle, water, bone, BMI).
export function bodyLatest(db: DB): BodyStatus {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  const order = Object.keys(BODY_DEFS);
  const rows = db.prepare(
    `SELECT d.key AS key, d.name AS name, d.unit AS unit, r.value AS value, r.measured_at AS measured_at
     FROM definitions d
     JOIN readings r ON r.id = (SELECT r2.id FROM readings r2 WHERE r2.definition_id=d.id ORDER BY r2.measured_at DESC, r2.id DESC LIMIT 1)
     WHERE d.category='body_comp'`
  ).all() as Array<{ key: string; name: string; unit: string; value: number; measured_at: string }>;
  const updated = (db.prepare(`SELECT v FROM meta WHERE k='body_updated'`).get() as { v: string } | undefined)?.v ?? null;
  const metrics = rows
    .map(r => ({ key: r.key.replace(/^body_/, ""), name: r.name, unit: r.unit, value: r.value, measured_at: r.measured_at }))
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  return {
    connected: rows.length > 0,
    updated,
    metrics,
    note: rows.length > 0 ? "From your Garmin Index S2, updated automatically." : "No scale data yet — step on your Index S2 (see docs/GARMIN.md).",
  };
}
