// Goals module (BUILD_SPEC §6.3). A TARGET = number + direction, measured against
// readings. Display = gap + trajectory (slope toward goal), not just current value.
// Quit-smoking date is a "days since" milestone.
import {
  type DB, insertTarget, listTargets, getTarget, readingsForDefinition, latestReading,
  getDefinitionByKey, insertDefinition, insertReading, updateTargetValue,
} from "../../shared/db.ts";
import type { Target, NewTarget } from "../../shared/types.ts";
import { todayLocal } from "../../shared/dates.ts";

export function createTarget(db: DB, t: NewTarget): number { return insertTarget(db, t); }

/* ---------- body weight: edit current + goal; "to go" (gap) recomputes itself ---------- */
const WEIGHT_KEY = "weight";
function weightDefId(db: DB): number {
  let d = getDefinitionByKey(db, WEIGHT_KEY);
  if (!d) { insertDefinition(db, { key: WEIGHT_KEY, name: "Weight", unit: "lb", category: "body", default_low: null, default_high: null, notes: null }); d = getDefinitionByKey(db, WEIGHT_KEY)!; }
  return d.id;
}
// Record a new current weight (a new READING). The latest reading is "current".
export function setWeight(db: DB, value: number, measuredAt?: string): number {
  return insertReading(db, { definition_id: weightDefId(db), event_id: null, value, unit: "lb", measured_at: measuredAt ?? todayLocal(), ref_low: null, ref_high: null, ref_source: "manual" });
}
// Set/replace the goal weight (updates the body weight TARGET in place — no dupes).
export function setGoalWeight(db: DB, value: number): number {
  const defId = weightDefId(db);
  const existing = listTargets(db).find(t => t.definition_id === defId && t.kind === "body")
    ?? listTargets(db).find(t => t.definition_id === defId);
  if (existing) { updateTargetValue(db, existing.id, value); return existing.id; }
  return insertTarget(db, { kind: "body", definition_id: defId, label: "Goal weight", target_value: value, direction: "decrease", range_low: null, range_high: null, start_date: null });
}

// Weight progress vs your highest-ever weigh-in: how much you've lost, how long
// it took (first day at your highest -> latest weigh-in), and the average per day.
export function weightStats(db: DB): { current: number | null; highest: number | null; lost: number | null; days: number | null; perDay: number | null } {
  const none = { current: null, highest: null, lost: null, days: null, perDay: null };
  const def = getDefinitionByKey(db, "weight");
  if (!def) return none;
  const last = latestReading(db, def.id);
  const cur = last?.value ?? null;
  // Row at the highest-ever value; MIN(measured_at) = the first day you hit that high.
  const hiRow = db.prepare(
    `SELECT value AS v, MIN(measured_at) AS d FROM readings
     WHERE definition_id=? AND value=(SELECT MAX(value) FROM readings WHERE definition_id=?)`
  ).get(def.id, def.id) as { v: number | null; d: string | null } | undefined;
  const hi = hiRow?.v ?? null;
  const lost = (cur != null && hi != null) ? Math.round((hi - cur) * 10) / 10 : null;
  let days: number | null = null, perDay: number | null = null;
  if (hiRow?.d && last?.measured_at) {
    const dd = Math.round((Date.parse(last.measured_at) - Date.parse(hiRow.d)) / 86400000);
    if (dd > 0) { days = dd; if (lost != null) perDay = Math.round((lost / dd) * 100) / 100; }
  }
  return { current: cur, highest: hi, lost, days, perDay };
}

const DAY = 86400000;
const dayNum = (iso: string) => Math.floor(Date.parse(iso) / DAY);

function slopePerDay(pts: { t: number; v: number }[]): number | null {
  if (pts.length < 2) return null;
  const n = pts.length;
  const sx = pts.reduce((a, p) => a + p.t, 0), sy = pts.reduce((a, p) => a + p.v, 0);
  const sxx = pts.reduce((a, p) => a + p.t * p.t, 0), sxy = pts.reduce((a, p) => a + p.t * p.v, 0);
  const denom = n * sxx - sx * sx;
  return denom === 0 ? null : (n * sxy - sx * sy) / denom;
}

export type Trend = "toward" | "away" | "flat" | "n/a";
export interface TargetProgress {
  target: Target;
  current: number | null;
  gap: number | null;                 // signed distance to goal (0 = met)
  met: boolean;
  unit_per_day: number | null;        // trajectory slope
  trend: Trend;
  projected_days_to_goal: number | null;
  days_since: number | null;          // for days_since milestones
}

export function evaluateTarget(db: DB, target: Target, asOf: string): TargetProgress {
  const base: TargetProgress = {
    target, current: null, gap: null, met: false, unit_per_day: null,
    trend: "n/a", projected_days_to_goal: null, days_since: null,
  };

  if (target.direction === "days_since") {
    if (!target.start_date) return base;
    const d = dayNum(asOf) - dayNum(target.start_date);
    return { ...base, days_since: Math.max(0, d), met: d >= 0 };
  }

  if (target.definition_id == null) return base;
  const last = latestReading(db, target.definition_id);
  if (!last) return base;
  const current = last.value;
  const pts = readingsForDefinition(db, target.definition_id).map(r => ({ t: dayNum(r.measured_at), v: r.value }));
  const slope = slopePerDay(pts);

  // gap (signed) + remaining distance to the goal boundary + which way is "toward"
  let gap = 0, remaining = 0, wantNegativeSlope = false, wantPositiveSlope = false;
  const tv = target.target_value ?? 0;
  switch (target.direction) {
    case "decrease":
      gap = current - tv; remaining = Math.max(0, current - tv); wantNegativeSlope = true; break;
    case "increase":
      gap = tv - current; remaining = Math.max(0, tv - current); wantPositiveSlope = true; break;
    case "maintain":
      gap = current - tv; remaining = Math.abs(current - tv); break;
    case "within_range": {
      const lo = target.range_low, hi = target.range_high;
      if (hi != null && current > hi) { gap = current - hi; remaining = current - hi; wantNegativeSlope = true; }
      else if (lo != null && current < lo) { gap = current - lo; remaining = lo - current; wantPositiveSlope = true; }
      else { gap = 0; remaining = 0; }
      break;
    }
  }
  const met = remaining === 0 || (target.direction === "decrease" && gap <= 0) || (target.direction === "increase" && gap >= 0);

  let trend: Trend = "n/a";
  if (slope != null) {
    if (Math.abs(slope) < 1e-9) trend = "flat";
    else if (wantNegativeSlope) trend = slope < 0 ? "toward" : "away";
    else if (wantPositiveSlope) trend = slope > 0 ? "toward" : "away";
    else trend = Math.abs(slope) < 1e-9 ? "flat" : "away"; // maintain: any drift is "away"
  }

  let projected: number | null = null;
  if (met) projected = 0;
  else if (slope != null && trend === "toward" && Math.abs(slope) > 0) projected = remaining / Math.abs(slope);

  return { target, current, gap, met, unit_per_day: slope, trend, projected_days_to_goal: projected, days_since: null };
}

/**
 * Is the smoke-free tracker paused? Read straight from `meta` rather than
 * importing the smoking module, to keep this module dependency-free.
 *
 * Why this check lives here: pausing also deletes the days_since target row, but
 * several code paths (e.g. saving smoking settings) will happily recreate it, and
 * then the milestone reappears on the dashboard after the owner asked for it to
 * be gone. The PAUSE FLAG IS AUTHORITATIVE — if it's set, the milestone is not
 * shown, whether or not a row exists.
 */
function smokePaused(db: DB): boolean {
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
    return !!db.prepare(`SELECT v FROM meta WHERE k='smoke_paused'`).get();
  } catch { return false; }
}

export function evaluateAll(db: DB, asOf: string): TargetProgress[] {
  const paused = smokePaused(db);
  return listTargets(db)
    .filter(t => !(paused && t.direction === "days_since"))
    .map(t => evaluateTarget(db, t, asOf));
}
