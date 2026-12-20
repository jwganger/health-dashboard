// Home blood-pressure log. One row per cuff reading, tagged morning/evening.
// The headline number is a rolling 7-day average (how clinicians read home BP),
// categorized against the US/AHA thresholds.
import { type DB } from "../../shared/db.ts";
import { localHour } from "../../shared/dates.ts";

export type BPLevel = "normal" | "elevated" | "stage1" | "stage2" | "crisis";
export interface BPCategory { level: BPLevel; label: string }

// AHA categories. A reading takes the WORSE of its systolic/diastolic classification.
export function category(systolic: number, diastolic: number): BPCategory {
  if (systolic > 180 || diastolic > 120) return { level: "crisis", label: "Hypertensive crisis" };
  if (systolic >= 140 || diastolic >= 90) return { level: "stage2", label: "Stage 2" };
  if (systolic >= 130 || diastolic >= 80) return { level: "stage1", label: "Stage 1" };
  if (systolic >= 120) return { level: "elevated", label: "Elevated" };
  return { level: "normal", label: "Normal" };
}

export interface BPInput { measured_at?: string; period?: "am" | "pm"; systolic: number; diastolic: number; pulse?: number | null; note?: string | null }
export interface BPReading { id: number; measured_at: string; period: "am" | "pm"; systolic: number; diastolic: number; pulse: number | null; note: string | null }

const nowISO = () => new Date().toISOString();
// AM/PM in the household timezone. getHours() used the SERVER clock, so on a Pi
// set to UTC an 8am reading in Central time was tagged "pm".
const periodFor = (iso: string) => (localHour(new Date(iso)) < 12 ? "am" : "pm");

export function addReading(db: DB, r: BPInput): number {
  const measured_at = r.measured_at || nowISO();
  const period = r.period || periodFor(measured_at);
  const res = db.prepare(
    `INSERT INTO bp_readings (measured_at, period, systolic, diastolic, pulse, note) VALUES (?,?,?,?,?,?)`
  ).run(measured_at, period, Math.round(r.systolic), Math.round(r.diastolic), r.pulse != null ? Math.round(r.pulse) : null, r.note ?? null);
  return Number(res.lastInsertRowid);
}

export function deleteReading(db: DB, id: number): void {
  db.prepare(`DELETE FROM bp_readings WHERE id=?`).run(id);
}

export function recent(db: DB, limit = 30): BPReading[] {
  return db.prepare(`SELECT * FROM bp_readings ORDER BY measured_at DESC, id DESC LIMIT ?`).all(limit) as unknown as BPReading[];
}

export interface BPAverage { systolic: number; diastolic: number; pulse: number | null; count: number }
// Average over the trailing `days` window ending at asOf (default now).
export function average(db: DB, days = 7, asOf?: string): BPAverage | null {
  // A bare "YYYY-MM-DD" means the END of that day, otherwise same-day readings
  // (logged at 8am/8pm) would fall outside the window.
  const end = asOf ? new Date(asOf.length === 10 ? asOf + "T23:59:59.999" : asOf) : new Date();
  const since = new Date(end.getTime() - days * 86400000).toISOString();
  const row = db.prepare(
    `SELECT AVG(systolic) AS s, AVG(diastolic) AS d, AVG(pulse) AS p, COUNT(*) AS n
     FROM bp_readings WHERE measured_at >= ? AND measured_at <= ?`
  ).get(since, end.toISOString()) as { s: number | null; d: number | null; p: number | null; n: number };
  if (!row.n) return null;
  return {
    systolic: Math.round(row.s as number),
    diastolic: Math.round(row.d as number),
    pulse: row.p != null ? Math.round(row.p) : null,
    count: row.n,
  };
}

export interface BPSummary {
  latest: BPReading | null;
  latestCategory: BPCategory | null;
  avg7: BPAverage | null;
  avg7Category: BPCategory | null;
  readings: BPReading[];
}
export function summary(db: DB, asOf?: string): BPSummary {
  const readings = recent(db, 30);
  const latest = readings[0] ?? null;
  const avg7 = average(db, 7, asOf);
  return {
    latest,
    latestCategory: latest ? category(latest.systolic, latest.diastolic) : null,
    avg7,
    avg7Category: avg7 ? category(avg7.systolic, avg7.diastolic) : null,
    readings,
  };
}
