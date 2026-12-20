// Closes the loop between bloodwork and what you eat. Out-of-range markers on your
// most recent draw (plus your blood-pressure average) set concrete DAILY nutrition
// targets — added sugar, fiber, sodium — and we measure today's food against them.
// Targets only exist when a result drives them, so every target carries its "why".
//
// These are general, widely-published dietary guidelines, not medical advice; the
// dashboard shows the reason so you can discuss it with your doctor.
import { type DB } from "../../shared/db.ts";
import { listDraws, getDraw } from "../bloodwork/index.ts";
import { average as bpAverage, category as bpCategory } from "../bloodpressure/index.ts";
import { todayLocal } from "../../shared/dates.ts";

export type TargetKey = "sugar" | "fiber" | "sodium";
export interface LabTarget {
  key: TargetKey; label: string; unit: string;
  direction: "max" | "min";
  target: number;
  today: number;
  onTrack: boolean;
  because: string[];
}
export interface LabTargets { drawDate: string | null; targets: LabTarget[]; drivers: string[] }

interface Rule { key: TargetKey; direction: "max" | "min"; value: number }
// marker key -> targets it drives when the marker is OUT of range (high)
// Sugar here is TOTAL sugar, because that's what food databases reliably report.
// (Added-sugar guidance is ~25-36 g/day; these totals are set a bit higher to allow
// for naturally occurring sugar in fruit and dairy.)
const MARKER_RULES: Record<string, Rule[]> = {
  triglycerides: [{ key: "sugar", direction: "max", value: 50 }, { key: "fiber", direction: "min", value: 30 }],
  glucose: [{ key: "sugar", direction: "max", value: 50 }, { key: "fiber", direction: "min", value: 30 }],
  hba1c: [{ key: "sugar", direction: "max", value: 50 }, { key: "fiber", direction: "min", value: 30 }],
  ldl: [{ key: "fiber", direction: "min", value: 30 }, { key: "sugar", direction: "max", value: 60 }],
  total_cholesterol: [{ key: "fiber", direction: "min", value: 30 }],
  non_hdl: [{ key: "fiber", direction: "min", value: 30 }],
  sodium: [{ key: "sodium", direction: "max", value: 2300 }],
};
const LABELS: Record<TargetKey, { label: string; unit: string }> = {
  sugar: { label: "Sugar (total)", unit: "g" },
  fiber: { label: "Fiber", unit: "g" },
  sodium: { label: "Sodium", unit: "mg" },
};

// How much of a nutrient today's logged meals contain.
function todayTotal(db: DB, key: string, date: string): number {
  const r = db.prepare(
    `SELECT COALESCE(SUM(r.value),0) AS s FROM readings r
     JOIN definitions d ON d.id=r.definition_id JOIN events e ON e.id=r.event_id
     WHERE d.key=? AND e.type='meal' AND substr(e.occurred_at,1,10)=?`
  ).get(key, date) as { s: number };
  return Math.round(r.s);
}

export function labTargets(db: DB, date?: string): LabTargets {
  const day = date ?? todayLocal();
  const acc = new Map<TargetKey, { direction: "max" | "min"; value: number; because: string[] }>();
  const drivers: string[] = [];

  const add = (r: Rule, why: string) => {
    const cur = acc.get(r.key);
    if (!cur) { acc.set(r.key, { direction: r.direction, value: r.value, because: [why] }); return; }
    // strictest wins: lowest cap for "max", highest floor for "min"
    cur.value = r.direction === "max" ? Math.min(cur.value, r.value) : Math.max(cur.value, r.value);
    if (!cur.because.includes(why)) cur.because.push(why);
  };

  // 1) most recent blood draw — any marker out of range drives its targets
  const draws = listDraws(db);
  const latest = draws.length ? getDraw(db, draws[0].id) : undefined;
  if (latest) {
    for (const m of latest.markers) {
      if (m.flag !== "high") continue;              // only high markers drive these targets
      const rules = MARKER_RULES[m.key];
      if (!rules) continue;
      const why = `${m.name} is high (${m.value} ${m.unit})`;
      drivers.push(why);
      for (const r of rules) add(r, why);
    }
  }

  // 2) blood pressure — an elevated 7-day average tightens sodium
  const avg = bpAverage(db, 7, day);
  if (avg) {
    const c = bpCategory(avg.systolic, avg.diastolic);
    if (c.level !== "normal") {
      const why = `Blood pressure is ${c.label} (${avg.systolic}/${avg.diastolic} avg)`;
      drivers.push(why);
      add({ key: "sodium", direction: "max", value: 1500 }, why);
    }
  }

  const targets: LabTarget[] = [...acc.entries()].map(([key, v]) => {
    const today = todayTotal(db, key, day);
    return {
      key, label: LABELS[key].label, unit: LABELS[key].unit,
      direction: v.direction, target: v.value, today,
      onTrack: v.direction === "max" ? today <= v.value : today >= v.value,
      because: v.because,
    };
  }).sort((a, b) => a.label.localeCompare(b.label));

  return { drawDate: latest?.date ?? null, targets, drivers };
}
