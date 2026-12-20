// Body-weight projection using the Hall / NIH Body Weight Planner dynamic model
// (Hall et al., Lancet 2011), implemented as a day-by-day simulation. Unlike the
// flat "3,500 kcal = 1 lb" rule, expenditure is recomputed every day from current
// fat/lean mass, so the curve flattens realistically over long horizons.
//
// We project from the AVERAGE daily calorie balance across every logged day since
// the dashboard started (intake from the food diary, expenditure from Garmin's
// daily total, or a Mifflin-St Jeor estimate when Garmin data is missing).
import { type DB } from "../../shared/db.ts";
import { todayLocal } from "../../shared/dates.ts";

export const LB_PER_KG = 2.2046226218;
export const lbToKg = (lb: number) => lb / LB_PER_KG;
export const kgToLb = (kg: number) => kg * LB_PER_KG;

export type Sex = "male" | "female";

// Mifflin-St Jeor resting metabolic rate (kcal/day). kg, cm, years.
export function mifflinRMR(kg: number, cm: number, age: number, sex: Sex): number {
  return 10 * kg + 6.25 * cm - 5 * age + (sex === "male" ? 5 : -161);
}
// Jackson body-fat % estimate from BMI + age (HERITAGE regression).
export function jacksonBodyFatPct(bmi: number, age: number, sex: Sex): number {
  const v = sex === "male"
    ? 0.14 * age + 37.31 * Math.log(bmi) - 103.94
    : 0.14 * age + 39.96 * Math.log(bmi) - 102.01;
  return Math.min(60, Math.max(5, v));
}

// Hall-model constants (kcal, kg, days).
const RHO_F = 9441, RHO_L = 1816;   // energy density of fat / lean tissue
const C = 2.0;                       // Forbes partition constant: p = C/(C+F)
const GAMMA_F = 3.1, GAMMA_L = 22.0; // RMR slopes vs fat / lean mass
const BETA_TEF = 0.10;               // thermic effect of feeding (on ΔEI)
const BETA_AT = 0.14, TAU_AT = 14;   // adaptive thermogenesis + relaxation (days)

// Simulate body weight (kg) per day, holding intake constant going forward.
//   bw0 = starting weight, f0 = starting fat mass, rmr0 = baseline RMR (Mifflin),
//   e0 = baseline expenditure (current TDEE), ei = sustained daily intake.
export function simulateKg(bw0: number, f0: number, rmr0: number, e0: number, ei: number, days: number): number[] {
  let F = f0, L = bw0 - f0, BW = bw0, AT = 0;
  const K = rmr0 - GAMMA_F * f0 - GAMMA_L * (bw0 - f0); // fits RMR at baseline masses
  const delta = (e0 - rmr0) / bw0;                       // activity coefficient (kcal/kg/day)
  const dEI = ei - e0;                                   // sustained intake change vs maintenance
  const out: number[] = [bw0];
  for (let d = 1; d <= days; d++) {
    AT += (BETA_AT * dEI - AT) / TAU_AT;
    const RMR = K + GAMMA_F * F + GAMMA_L * L;
    const EE = RMR + delta * BW + BETA_TEF * dEI + AT;
    const bal = ei - EE;
    const p = C / (C + F);
    F += (1 - p) * bal / RHO_F;
    L += p * bal / RHO_L;
    if (F < 2) F = 2; // floor: can't lose essentially all fat
    BW = F + L;
    out.push(BW);
  }
  return out;
}

/* ----------------------------- data + settings ----------------------------- */
function meta(db: DB, k: string): string | null {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  return (db.prepare(`SELECT v FROM meta WHERE k=?`).get(k) as { v: string } | undefined)?.v ?? null;
}
function setMeta(db: DB, k: string, v: string): void {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  db.prepare(`INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).run(k, v);
}

export interface ProjSettings { heightCm: number | null; age: number | null; sex: Sex; activity: number; customDate: string | null }
export function getProjSettings(db: DB): ProjSettings {
  const h = meta(db, "proj_height_cm"), a = meta(db, "proj_age"), s = meta(db, "proj_sex"), act = meta(db, "proj_activity"), cd = meta(db, "proj_custom_date");
  return {
    heightCm: h != null ? Number(h) : null,
    age: a != null ? Number(a) : null,
    sex: (s === "female" ? "female" : "male"),
    activity: act != null ? Number(act) : 1.55,
    customDate: cd,
  };
}
export interface ProjInput { heightCm?: number | null; age?: number | null; sex?: Sex; activity?: number; customDate?: string | null }
export function setProjSettings(db: DB, s: ProjInput): void {
  if (s.heightCm != null) setMeta(db, "proj_height_cm", String(s.heightCm));
  if (s.age != null) setMeta(db, "proj_age", String(s.age));
  if (s.sex) setMeta(db, "proj_sex", s.sex);
  if (s.activity != null) setMeta(db, "proj_activity", String(s.activity));
  if (s.customDate !== undefined) setMeta(db, "proj_custom_date", s.customDate ?? "");
}

// Start the projection from your RECENT weight — the average of the last few
// weigh-ins. (A lifetime EWMA lags badly during fast loss, starting the forecast
// well above where you actually are, which flattens the near-term projection.)
function trendWeightLb(db: DB): number | null {
  const rows = db.prepare(
    `SELECT r.value AS v FROM readings r JOIN definitions d ON d.id=r.definition_id
     WHERE d.key='weight' ORDER BY r.measured_at DESC, r.id DESC LIMIT 3`
  ).all() as Array<{ v: number }>;
  if (!rows.length) return null;
  return Math.round((rows.reduce((a, r) => a + r.v, 0) / rows.length) * 10) / 10;
}
function goalWeightLb(db: DB): number | null {
  const r = db.prepare(
    `SELECT t.target_value AS g FROM targets t JOIN definitions d ON d.id=t.definition_id
     WHERE t.kind='body' AND d.key='weight' AND t.target_value IS NOT NULL ORDER BY t.id DESC LIMIT 1`
  ).get() as { g: number } | undefined;
  return r?.g ?? null;
}
// Average daily intake (kcal) over days that have logged meals + how many days.
function avgIntake(db: DB): { avg: number | null; days: number } {
  const r = db.prepare(
    `SELECT AVG(s) AS avg, COUNT(*) AS n FROM
       (SELECT SUM(r.value) AS s FROM readings r
        JOIN definitions d ON d.id=r.definition_id JOIN events e ON e.id=r.event_id
        WHERE d.key='calories' AND e.type='meal' GROUP BY substr(e.occurred_at,1,10))`
  ).get() as { avg: number | null; n: number };
  return { avg: r.avg, days: r.n };
}
// Average daily Garmin total burn (kcal) over days with wearable calories.
function avgBurn(db: DB): { avg: number | null; days: number } {
  const r = db.prepare(
    `SELECT AVG(v) AS avg, COUNT(*) AS n FROM
       (SELECT MAX(r.value) AS v FROM readings r JOIN definitions d ON d.id=r.definition_id
        WHERE d.key='w_calories' GROUP BY substr(r.measured_at,1,10))`
  ).get() as { avg: number | null; n: number };
  return { avg: r.avg, days: r.n };
}

// Latest body-fat % from the scale, if any — lets us compute RMR the accurate,
// lean-mass way (Katch-McArdle), the same basis Garmin uses.
function latestBodyFatPct(db: DB): number | null {
  const r = db.prepare(
    `SELECT r.value AS v FROM readings r JOIN definitions d ON d.id=r.definition_id
     WHERE d.key='body_body_fat' ORDER BY r.measured_at DESC, r.id DESC LIMIT 1`
  ).get() as { v: number } | undefined;
  return r?.v ?? null;
}

const HORIZONS: Array<{ label: string; days: number }> = [
  { label: "1 month", days: 30 }, { label: "2 months", days: 61 }, { label: "3 months", days: 91 },
  { label: "6 months", days: 183 }, { label: "9 months", days: 274 }, { label: "12 months", days: 365 },
  { label: "18 months", days: 548 },
];
const CAP_DAYS = 1825; // 5-year simulation cap

export interface ProjPoint { label: string; days: number; weightLb: number }

/**
 * Weights worth calling out on the way down. These are psychological, not
 * clinical — "getting out of the 200s" lands differently from "12 months".
 * A milestone already passed is reported as reached rather than dropped, so
 * the card can give credit for it.
 */
export interface Milestone { label: string; weightLb: number; date: string | null; days: number | null; reached: boolean }
export const MILESTONES: Array<{ label: string; weightLb: number }> = [
  { label: "Under 200 lb", weightLb: 199.9 },
];
export interface Projection {
  ready: boolean;
  reason?: string;
  settings: ProjSettings;
  currentWeightLb: number | null;
  goalWeightLb: number | null;
  avgIntake: number | null;
  expenditure: number | null;
  expenditureSource: "garmin" | "formula" | null;
  dailyGapKcal: number | null;
  horizons: ProjPoint[];
  custom: { date: string; weightLb: number } | null;
  milestones: Milestone[];
  goalDate: string | null;
}

export function project(db: DB, asOf?: string): Projection {
  const date = asOf ?? todayLocal();
  const settings = getProjSettings(db);
  const base: Projection = {
    ready: false, settings, currentWeightLb: trendWeightLb(db), goalWeightLb: goalWeightLb(db),
    avgIntake: null, expenditure: null, expenditureSource: null, dailyGapKcal: null,
    horizons: [], custom: null, milestones: [], goalDate: null,
  };
  if (settings.heightCm == null || settings.age == null) return { ...base, reason: "Add your height, age, and sex below to enable projections." };
  if (base.currentWeightLb == null) return { ...base, reason: "Log a current weight first." };
  const intake = avgIntake(db);
  if (!intake.avg || intake.days < 3) return { ...base, reason: "Log a few days of food first — projections use your average intake since you started." };

  const bw0 = lbToKg(base.currentWeightLb);
  const bf = latestBodyFatPct(db);   // from the scale, if we have it
  // (1) Body-fat-aware resting rate: Katch-McArdle when we know body fat (accurate
  // for higher-fat bodies), else the generic Mifflin-St Jeor.
  const rmr0 = bf != null
    ? 370 + 21.6 * (bw0 * (1 - bf / 100))
    : mifflinRMR(bw0, settings.heightCm, settings.age, settings.sex);
  // (2) Never assume zero daily movement: floor expenditure at a normal sedentary
  // level (resting × 1.2). Prefer measured Garmin when it clears that floor.
  const floor = rmr0 * 1.2;
  const burn = avgBurn(db);
  let e0: number, src: "garmin" | "formula";
  if (burn.avg && burn.days >= 3 && burn.avg >= floor) { e0 = burn.avg; src = "garmin"; }
  else if (burn.avg && burn.days >= 3) { e0 = floor; src = "formula"; } // measured but implausibly low -> floor
  else { e0 = Math.max(rmr0 * settings.activity, floor); src = "formula"; }
  const ei = intake.avg;
  const f0 = ((bf != null ? bf : jacksonBodyFatPct(bw0 / Math.pow(settings.heightCm / 100, 2), settings.age, settings.sex)) / 100) * bw0;

  const series = simulateKg(bw0, f0, rmr0, e0, ei, CAP_DAYS); // kg per day, index = day
  const at = (days: number) => kgToLb(series[Math.min(days, CAP_DAYS)]);

  const horizons = HORIZONS.map(h => ({ label: h.label, days: h.days, weightLb: Math.round(at(h.days) * 10) / 10 }));

  let custom: { date: string; weightLb: number } | null = null;
  if (settings.customDate) {
    const d = Math.round((Date.parse(settings.customDate) - Date.parse(date)) / 86400000);
    if (d > 0) custom = { date: settings.customDate, weightLb: Math.round(at(d) * 10) / 10 };
  }

  // First day the projected trend crosses a target weight. Shared by the goal
  // date and every milestone, so they can never disagree with each other.
  const crossing = (target: number): { date: string; days: number } | null => {
    const losing = (base.currentWeightLb as number) > target;
    for (let d = 1; d <= CAP_DAYS; d++) {
      const w = kgToLb(series[d]);
      if ((losing && w <= target) || (!losing && w >= target)) {
        return { date: new Date(Date.parse(date) + d * 86400000).toISOString().slice(0, 10), days: d };
      }
    }
    return null;
  };

  const milestones: Milestone[] = MILESTONES.map(ms => {
    if ((base.currentWeightLb as number) <= ms.weightLb) {
      return { ...ms, date: null, days: null, reached: true };
    }
    const c = crossing(ms.weightLb);
    return { ...ms, date: c ? c.date : null, days: c ? c.days : null, reached: false };
  });

  // Projected date to reach goal weight (first day the trend crosses it).
  const goal = base.goalWeightLb;
  const goalDate = goal != null ? (crossing(goal)?.date ?? null) : null;

  return {
    ready: true, settings, currentWeightLb: Math.round(base.currentWeightLb * 10) / 10, goalWeightLb: goal,
    avgIntake: Math.round(ei), expenditure: Math.round(e0), expenditureSource: src,
    dailyGapKcal: Math.round(ei - e0), horizons, custom, milestones, goalDate,
  };
}
