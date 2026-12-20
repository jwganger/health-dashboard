// Weekly check-in: the last 7 days compared with the 7 before, so you can see what
// actually moved rather than reacting to a single day. Everything comes from data
// already logged (weigh-ins, food diary, Garmin steps).
import { type DB } from "../../shared/db.ts";
import { todayLocal } from "../../shared/dates.ts";

const DAY = 86400000;
const shift = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const r1 = (n: number) => Math.round(n * 10) / 10;

export interface WeekStat { thisWeek: number | null; lastWeek: number | null; delta: number | null }
export interface WeeklyCheckin {
  from: string; to: string;
  weightAvg: WeekStat;   // lb, average of weigh-ins
  intakeAvg: WeekStat;   // kcal/day across days with food logged
  stepsAvg: WeekStat;    // steps/day
  daysLogged: number;    // days with food logged, out of 7
  notes: string[];
}

// Average of one reading-per-day aggregate over a date range.
function avgPerDay(db: DB, key: string, agg: "avg" | "sum" | "max", start: string, end: string): { avg: number | null; days: number } {
  const inner = agg === "sum" ? "SUM(r.value)" : agg === "max" ? "MAX(r.value)" : "AVG(r.value)";
  const row = db.prepare(
    `SELECT AVG(v) AS avg, COUNT(*) AS n FROM
       (SELECT ${inner} AS v FROM readings r JOIN definitions d ON d.id=r.definition_id
        WHERE d.key=? AND substr(r.measured_at,1,10) BETWEEN ? AND ?
        GROUP BY substr(r.measured_at,1,10))`
  ).get(key, start, end) as { avg: number | null; n: number };
  return { avg: row.avg, days: row.n };
}
// Food intake is tied to meal EVENTS, so it needs its own join.
function intakePerDay(db: DB, start: string, end: string): { avg: number | null; days: number } {
  const row = db.prepare(
    `SELECT AVG(v) AS avg, COUNT(*) AS n FROM
       (SELECT SUM(r.value) AS v FROM readings r
        JOIN definitions d ON d.id=r.definition_id JOIN events e ON e.id=r.event_id
        WHERE d.key='calories' AND e.type='meal' AND substr(e.occurred_at,1,10) BETWEEN ? AND ?
        GROUP BY substr(e.occurred_at,1,10))`
  ).get(start, end) as { avg: number | null; n: number };
  return { avg: row.avg, days: row.n };
}

const stat = (a: number | null, b: number | null, round = r1): WeekStat => ({
  thisWeek: a != null ? round(a) : null,
  lastWeek: b != null ? round(b) : null,
  delta: a != null && b != null ? round(a - b) : null,
});

export function weeklyCheckin(db: DB, asOf?: string): WeeklyCheckin {
  const to = asOf ?? todayLocal();
  const from = shift(to, -6);          // this week = 7 days inclusive
  const pFrom = shift(to, -13), pTo = shift(to, -7);

  const w = avgPerDay(db, "weight", "avg", from, to), wPrev = avgPerDay(db, "weight", "avg", pFrom, pTo);
  const i = intakePerDay(db, from, to), iPrev = intakePerDay(db, pFrom, pTo);
  const s = avgPerDay(db, "w_steps", "max", from, to), sPrev = avgPerDay(db, "w_steps", "max", pFrom, pTo);

  const weightAvg = stat(w.avg, wPrev.avg);
  const intakeAvg = stat(i.avg, iPrev.avg, Math.round);
  const stepsAvg = stat(s.avg, sPrev.avg, Math.round);

  const notes: string[] = [];
  if (weightAvg.delta != null) {
    const d = weightAvg.delta;
    notes.push(d < 0 ? `Down ${Math.abs(d)} lb on average vs last week.`
      : d > 0 ? `Up ${d} lb on average vs last week.` : `Weight held steady vs last week.`);
  } else if (weightAvg.thisWeek != null) {
    notes.push(`Averaged ${weightAvg.thisWeek} lb this week (no prior week to compare).`);
  }
  if (intakeAvg.thisWeek != null) {
    notes.push(intakeAvg.delta != null
      ? `Ate ${intakeAvg.thisWeek} cal/day on average (${intakeAvg.delta > 0 ? "+" : ""}${intakeAvg.delta} vs last week).`
      : `Ate ${intakeAvg.thisWeek} cal/day on average.`);
  }
  notes.push(`Logged food on ${i.days} of 7 days.`);
  if (i.days < 5) notes.push(`More logging days make your calorie and projection numbers more reliable.`);
  if (stepsAvg.thisWeek != null && stepsAvg.delta != null) {
    notes.push(`Averaged ${stepsAvg.thisWeek} steps/day (${stepsAvg.delta > 0 ? "+" : ""}${stepsAvg.delta} vs last week).`);
  }

  return { from, to, weightAvg, intakeAvg, stepsAvg, daysLogged: i.days, notes };
}
