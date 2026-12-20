// Reading the person's current lab picture, and everything derived from it:
// calculated markers, optimal ranges, percentiles, lab-state flags, and the
// hard-coded critical values (docs/GUIDANCE_SPEC.md §3, §4).
//
// Design rule inherited from the research: a reference interval is just the
// middle 95% of a reference population, so 1 in 20 healthy people falls outside
// any given one. A single marginal value is NOISE UNTIL IT REPEATS, and this
// module says so rather than flagging it as a finding.
import { type DB } from "../../shared/db.ts";
import { markerHistory, flagFor, type RangeFlag } from "../bloodwork/index.ts";
import { getProjSettings } from "../projection/index.ts";

export interface LabValue {
  key: string; name: string; unit: string;
  value: number; date: string;
  ref_low: number | null; ref_high: number | null;
  flag: RangeFlag;
  /** Same direction of abnormality on the previous draw too. */
  repeated: boolean;
  /** How many draws we have for this marker. */
  points: number;
  previous: number | null;
}

export function latest(db: DB, key: string): LabValue | null {
  const h = markerHistory(db, key);
  if (!h || !h.points.length) return null;
  const pts = h.points;
  const p = pts[pts.length - 1];
  const prev = pts.length > 1 ? pts[pts.length - 2] : null;
  return {
    key, name: h.name, unit: h.unit, value: p.value, date: p.date,
    ref_low: p.ref_low, ref_high: p.ref_high, flag: p.flag,
    repeated: !!prev && prev.flag === p.flag && p.flag !== "in_range",
    points: pts.length, previous: prev ? prev.value : null,
  };
}

export function panel(db: DB, keys: string[]): Record<string, LabValue | null> {
  const out: Record<string, LabValue | null> = {};
  for (const k of keys) out[k] = latest(db, k);
  return out;
}

const CORE = [
  "triglycerides", "hdl", "ldl", "total_cholesterol", "glucose", "hba1c", "hs_crp",
  "alt", "ast", "creatinine", "egfr", "testosterone", "psa", "platelets", "insulin", "vitamin_d",
];
export const coreLabs = (db: DB) => panel(db, CORE);

/* ------------------------------------------------------- calculated markers -- */

export interface Derived {
  key: string; name: string; value: number; unit: string;
  interpretation: string;
  /** What it's computed from, so it can never look like a test you paid for. */
  from: string;
  flag: RangeFlag;
  note?: string;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Markers you get for free from results already logged. The Function Health v.
 * Superpower lawsuit revealed that a large share of commercially advertised
 * "biomarkers" are exactly this — ratios recomputed from a much smaller panel.
 */
export function derived(db: DB): Derived[] {
  const L = coreLabs(db);
  const out: Derived[] = [];
  const v = (k: string) => (L[k] ? L[k]!.value : null);

  const tg = v("triglycerides"), hdl = v("hdl"), tc = v("total_cholesterol");
  const alt = v("alt"), ast = v("ast"), plt = v("platelets"), ins = v("insulin"), glu = v("glucose");

  if (tg != null && hdl != null && hdl > 0) {
    const ratio = r2(tg / hdl);
    out.push({
      key: "tg_hdl", name: "Triglyceride / HDL ratio", value: ratio, unit: "",
      from: "triglycerides ÷ HDL",
      flag: ratio >= 3 ? "high" : "in_range",
      interpretation: ratio >= 3
        ? "High. This is one of the better rough signals of insulin resistance, and it agrees with your A1c."
        : "Reasonable. Suggests insulin is working normally.",
      note: "Below about 2 is good; 3 or above suggests insulin resistance.",
    });
  }
  if (tc != null && hdl != null) {
    const nonHdl = r2(tc - hdl);
    out.push({
      key: "non_hdl", name: "Non-HDL cholesterol", value: nonHdl, unit: "mg/dL",
      from: "total cholesterol − HDL", flag: nonHdl > 130 ? "high" : "in_range",
      interpretation: nonHdl > 130
        ? "Above target. This counts every artery-clogging particle, not just LDL."
        : "Good. A better risk number than LDL alone, and yours looks fine.",
    });
  }
  if (ast != null && alt != null && alt > 0) {
    const dr = r2(ast / alt);
    out.push({
      key: "de_ritis", name: "AST / ALT ratio", value: dr, unit: "",
      from: "AST ÷ ALT", flag: "in_range",
      interpretation: dr < 1
        ? "Below 1. When liver enzymes are up and this ratio is low, the usual explanation is fatty liver rather than alcohol."
        : "Above 1. Worth discussing with your doctor — this pattern points away from simple fatty liver.",
      note: "This is a clue you don't get from a screen that just says 'ALT: high'.",
    });
  }
  // FIB-4 — the gate on every serious liver decision. Needs a platelet count.
  // FIB-4 is age-weighted, so it uses the real age from the profile (set on the
  // Projection card). It used to be hardcoded to 55 for a 46-year-old, which
  // overstated the score by ~8%. No age on file → no score, rather than a guess.
  const age = getProjSettings(db).age;
  if (ast != null && alt != null && plt != null && plt > 0 && age != null && age > 0) {
    const fib4 = r2((age * ast) / (plt * Math.sqrt(alt)));
    out.push({
      key: "fib4", name: "FIB-4 liver fibrosis score", value: fib4, unit: "",
      from: "age, AST, ALT and platelet count", flag: fib4 >= 1.3 ? "high" : "in_range",
      interpretation: fib4 < 1.3
        ? "Low risk of advanced liver scarring. This is the reassuring result."
        : "Not in the low-risk band. This is a conversation to have with your doctor — it doesn't diagnose anything on its own.",
    });
  }
  if (ins != null && glu != null) {
    const homa = r2((ins * glu) / 405);
    out.push({
      key: "homa_ir", name: "HOMA-IR (insulin resistance)", value: homa, unit: "",
      from: "fasting insulin × fasting glucose ÷ 405",
      flag: homa >= 2 ? "high" : "in_range",
      interpretation: homa >= 2 ? "Suggests insulin resistance." : "Suggests normal insulin sensitivity.",
    });
  }
  return out;
}

/* --------------------------------------------- what to ask for next time ---- */

export interface AskNext { key: string; name: string; why: string; priority: number }

/**
 * A running list of markers worth adding to the next draw, derived from what's
 * MISSING rather than from what's abnormal. Most of the value in a panel is in
 * the two or three tests nobody thought to order.
 */
export function askNext(db: DB): AskNext[] {
  const L = coreLabs(db);
  const out: AskNext[] = [];
  const has = (k: string) => L[k] != null;

  if (!has("platelets")) out.push({
    key: "platelets", name: "Platelet count (CBC)", priority: 1,
    why: "The one missing ingredient for FIB-4, the standard liver-scarring score. You already have the other three. This is the single highest-value test to add.",
  });
  if (!has("insulin")) out.push({
    key: "insulin", name: "Fasting insulin", priority: 2,
    why: "Turns your glucose into a real insulin-resistance measure (HOMA-IR). Your A1c says prediabetes; this says how hard your pancreas is working to hold the line.",
  });
  if (!has("vitamin_d")) out.push({
    key: "vitamin_d", name: "Vitamin D (25-OH)", priority: 3,
    why: "Worth measuring before supplementing rather than after. Correcting a real deficiency is worthwhile; taking it blind is not.",
  });
  if (has("testosterone")) out.push({
    key: "testosterone_free", name: "Free testosterone, SHBG, LH, FSH", priority: 2,
    why: "About 30% of men with one low testosterone result are normal on a repeat. Obesity lowers SHBG, which can make total testosterone look worse than the free level really is. A morning fasting repeat with these extras tells you what's actually going on.",
  });
  if (!has("ggt")) out.push({
    key: "ggt", name: "GGT", priority: 4,
    why: "Cheap, and helps separate causes of a raised ALT.",
  });
  if (!has("apob")) out.push({
    key: "apob", name: "ApoB", priority: 4,
    why: "A better measure of artery risk than LDL, especially when triglycerides are high — which can make LDL look falsely reassuring.",
  });
  return out.sort((a, b) => a.priority - b.priority);
}

/* ------------------------------------------------------------ lab flags ----- */

/**
 * Turns the lab picture into simple named states the evidence library's
 * contraindications key off (e.g. "alt_elevated"). Kept deliberately small.
 */
export function labFlags(db: DB): string[] {
  const L = coreLabs(db);
  const f: string[] = [];
  const v = (k: string) => (L[k] ? L[k]!.value : null);
  const alt = v("alt"), a1c = v("hba1c"), tg = v("triglycerides"), ldl = v("ldl");
  const crp = v("hs_crp"), t = v("testosterone"), egfr = v("egfr");

  if (alt != null && alt > 56) f.push("alt_elevated");
  if (a1c != null && a1c >= 5.7 && a1c < 6.5) f.push("prediabetes");
  if (a1c != null && a1c >= 6.5) f.push("diabetes_range");
  if (tg != null && tg >= 200) f.push("trig_high");
  if (ldl != null && ldl <= 70) f.push("ldl_optimal");
  if (crp != null && crp > 3) f.push("inflammation_high");
  if (t != null && t < 264) f.push("testosterone_low");
  if (egfr != null && egfr < 60) f.push("kidney_reduced");
  return f;
}

/* --------------------------------------------------------- critical values -- */

export interface CriticalAlert { key: string; name: string; value: number; message: string }

// These bypass ALL optimisation logic. The one genuinely non-replicable thing
// the paid services do is phone you when a value is dangerous; this is the
// substitute. Thresholds are conventional critical-value limits.
const CRITICAL: Array<{ key: string; low?: number; high?: number; what: string }> = [
  { key: "potassium", low: 2.5, high: 6.5, what: "Potassium is at a level that can affect heart rhythm" },
  { key: "glucose", low: 50, high: 400, what: "Blood sugar is at a dangerous level" },
  { key: "hemoglobin", low: 7, what: "Haemoglobin is very low" },
  { key: "platelets", low: 50, what: "Platelet count is very low" },
  { key: "calcium", low: 6.5, high: 13, what: "Calcium is at a dangerous level" },
  { key: "sodium", low: 120, high: 160, what: "Sodium is at a dangerous level" },
  { key: "creatinine", high: 4, what: "Creatinine suggests a serious drop in kidney function" },
  { key: "alt", high: 500, what: "Liver enzymes are severely elevated" },
];

export function criticalValues(db: DB): CriticalAlert[] {
  const out: CriticalAlert[] = [];
  for (const c of CRITICAL) {
    const v = latest(db, c.key);
    if (!v) continue;
    if ((c.low != null && v.value < c.low) || (c.high != null && v.value > c.high)) {
      out.push({
        key: c.key, name: v.name, value: v.value,
        message: `${c.what} (${v.name} ${v.value} ${v.unit}). This is not something to optimise or research — contact a doctor now.`,
      });
    }
  }
  return out;
}

/* ------------------------------------------------- optimal ranges + provenance */

export interface OptimalRange {
  key: string; low: number | null; high: number | null; unit: string;
  /** Where the tighter band came from, so it can be argued with. */
  source: string; sourceUrl?: string;
}

// Data, not code (PANTRY of the same idea: thresholds should be revisable
// without a deploy). Every entry states its provenance; where it's a judgment
// call, it says so plainly rather than implying a citation exists.
export const OPTIMAL: OptimalRange[] = [
  { key: "triglycerides", low: null, high: 100, unit: "mg/dL", source: "AHA: <150 normal, <100 optimal", sourceUrl: "https://www.ahajournals.org/doi/10.1161/CIR.0000000000000709" },
  { key: "hba1c", low: null, high: 5.6, unit: "%", source: "ADA: 5.7–6.4 is prediabetes, so optimal is below 5.7" },
  { key: "hs_crp", low: null, high: 1.0, unit: "mg/L", source: "AHA/CDC cardiovascular risk categories: <1 low risk, >3 high risk" },
  { key: "alt", low: null, high: 33, unit: "IU/L", source: "ACG 2017 guidance — true upper limit for men is ~33, well below most lab ranges", sourceUrl: "https://journals.lww.com/ajg/fulltext/2017/01000/acg_clinical_guideline__evaluation_of_abnormal.9.aspx" },
  { key: "ldl", low: null, high: 100, unit: "mg/dL", source: "Conventional optimal; lower is better in the presence of other risk" },
  { key: "glucose", low: 70, high: 99, unit: "mg/dL", source: "ADA: 100–125 is impaired fasting glucose" },
  { key: "testosterone", low: 400, high: 900, unit: "ng/dL", source: "JUDGMENT CALL — lab range starts at 264, but symptomatic men are often treated below 400. Discuss with a physician; this band is not a guideline." },
  { key: "egfr", low: 90, high: null, unit: "mL/min/1.73m2", source: "KDIGO: ≥90 is normal; 60–89 is mildly reduced" },
  { key: "vitamin_d", low: 30, high: 60, unit: "ng/mL", source: "Endocrine Society sufficiency threshold 30 ng/mL" },
];

export const optimalFor = (key: string) => OPTIMAL.find(o => o.key === key);

/* ------------------------------------------------------------- percentiles -- */

// Approximate US male 45–64 distributions, for framing rather than diagnosis.
// Percentile = share of men BELOW this value. Derived from published NHANES
// summary statistics; treat as indicative, not exact.
const NHANES: Record<string, Array<[number, number]>> = {
  triglycerides: [[60, 10], [85, 25], [115, 50], [160, 75], [230, 90], [300, 95]],
  hba1c: [[5.1, 10], [5.3, 25], [5.6, 50], [5.9, 75], [6.4, 90], [7.0, 95]],
  ldl: [[70, 10], [88, 25], [108, 50], [130, 75], [155, 90], [172, 95]],
  hs_crp: [[0.3, 10], [0.6, 25], [1.3, 50], [2.9, 75], [5.5, 90], [8.0, 95]],
  total_cholesterol: [[142, 10], [163, 25], [188, 50], [214, 75], [242, 90], [260, 95]],
  glucose: [[85, 10], [92, 25], [99, 50], [108, 75], [123, 90], [140, 95]],
  waist: [[86, 10], [95, 25], [102, 50], [112, 75], [122, 90], [130, 95]],  // cm
  bmi: [[22.5, 10], [25.2, 25], [28.3, 50], [32.0, 75], [36.5, 90], [39.8, 95]],
};

/** Percentile of US men aged 45–64 below this value. Null when we have no data. */
export function percentile(key: string, value: number): number | null {
  const t = NHANES[key];
  if (!t) return null;
  if (value <= t[0][0]) return t[0][1];
  if (value >= t[t.length - 1][0]) return t[t.length - 1][1];
  for (let i = 1; i < t.length; i++) {
    const [x0, p0] = t[i - 1], [x1, p1] = t[i];
    if (value <= x1) return Math.round(p0 + ((value - x0) / (x1 - x0)) * (p1 - p0));
  }
  return null;
}

/** For markers where LOWER is better, being high in the distribution is bad. */
const LOWER_IS_BETTER = new Set(["triglycerides", "hba1c", "ldl", "hs_crp", "total_cholesterol", "glucose", "waist", "bmi"]);

export interface PercentileView { key: string; name: string; value: number; percentile: number; better: string }
export function percentiles(db: DB): PercentileView[] {
  const L = coreLabs(db);
  const out: PercentileView[] = [];
  for (const key of Object.keys(NHANES)) {
    const lv = L[key];
    if (!lv) continue;
    const p = percentile(key, lv.value);
    if (p == null) continue;
    const betterPct = LOWER_IS_BETTER.has(key) ? 100 - p : p;
    out.push({
      key, name: lv.name, value: lv.value, percentile: p,
      better: `Better than ${betterPct}% of men your age`,
    });
  }
  return out;
}

export { flagFor };
