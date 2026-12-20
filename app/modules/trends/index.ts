// Trends module — daily time-series for the dashboard's progress charts. Every
// metric is already a READING; this aggregates per day over a window.
import { type DB } from "../../shared/db.ts";

export interface Point { date: string; value: number }
type Agg = "last" | "max" | "sum" | "avg";

// One metric's per-day series since `sinceDate`. 'last' uses SQLite's bare-column
// rule (value comes from the row with MAX(id) in the group = newest that day).
function dailySeries(db: DB, key: string, agg: Agg, sinceDate: string): Point[] {
  const valExpr = agg === "sum" ? "SUM(r.value)" : agg === "max" ? "MAX(r.value)" : agg === "avg" ? "AVG(r.value)" : "r.value";
  const extra = agg === "last" ? ", MAX(r.id) AS _mid" : "";
  const rows = db.prepare(
    `SELECT substr(r.measured_at,1,10) AS d, ${valExpr} AS v${extra}
     FROM readings r JOIN definitions dd ON dd.id = r.definition_id
     WHERE dd.key = ? AND substr(r.measured_at,1,10) >= ?
     GROUP BY d ORDER BY d`
  ).all(key, sinceDate) as Array<{ d: string; v: number }>;
  return rows.map(r => ({ date: r.d, value: Math.round(Number(r.v) * 10) / 10 }));
}

export interface Trends { weight: Point[]; steps: Point[]; resting_hr: Point[]; calories_in: Point[]; body_fat: Point[]; muscle: Point[]; }
export function trends(db: DB, days = 30): Trends {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  return {
    weight: dailySeries(db, "weight", "last", since),
    steps: dailySeries(db, "w_steps", "max", since),          // most steps recorded that day = the day's total
    resting_hr: dailySeries(db, "w_resting_hr", "last", since),
    calories_in: dailySeries(db, "calories", "sum", since),    // nutrition calories logged that day
    body_fat: dailySeries(db, "body_body_fat", "last", since), // from the Index S2 scale
    muscle: dailySeries(db, "body_skeletal_muscle", "last", since),
  };
}
