// The experiment loop (docs/GUIDANCE_SPEC.md §5).
//
// Nothing gets "recommended" here in the vague sense. Starting something creates
// an EXPERIMENT with a dose, a target marker, and a review date. At the review
// date the marker is re-read and a verdict is issued: worked, didn't, or
// unclear. Stopping something keeps the row forever, with the reason.
//
// This is the piece every commercial product omits, because "we tested it and
// it did nothing" doesn't sell a subscription. A personal system has no product
// to sell, so negative results are first-class output.
import { type DB } from "../../shared/db.ts";
import { byId, type Intervention } from "./evidence.ts";
import { latest } from "./labs.ts";
import { todayLocal } from "../../shared/dates.ts";

export type ExpStatus = "active" | "stopped" | "completed";
export type Verdict = "worked" | "no_effect" | "worse" | "unclear" | "pending";

export function initExperiments(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS experiments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      intervention_id TEXT NOT NULL,
      name TEXT NOT NULL,
      dose TEXT NOT NULL DEFAULT '',
      target_marker TEXT,
      baseline_value REAL,
      baseline_date TEXT,
      goal_value REAL,
      started_at TEXT NOT NULL,
      review_at TEXT,
      stopped_at TEXT,
      stop_reason TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','stopped','completed')),
      verdict TEXT NOT NULL DEFAULT 'pending',
      verdict_note TEXT,
      end_value REAL,
      person TEXT NOT NULL DEFAULT 'owner',
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS idx_exp_status ON experiments(status);
  `);
}

export interface Experiment {
  id: number; intervention_id: string; name: string; dose: string;
  target_marker: string | null; baseline_value: number | null; baseline_date: string | null;
  goal_value: number | null; started_at: string; review_at: string | null;
  stopped_at: string | null; stop_reason: string | null;
  status: ExpStatus; verdict: Verdict; verdict_note: string | null;
  end_value: number | null; person: string;
}

const today = () => todayLocal();
const addWeeks = (iso: string, w: number) =>
  new Date(new Date(iso + "T00:00:00").getTime() + w * 7 * 86400000).toISOString().slice(0, 10);

export interface StartInput {
  interventionId: string; dose?: string; startedAt?: string;
  targetMarker?: string; goalValue?: number | null; person?: string;
  /** Overrides the library's time-to-effect. */
  reviewWeeks?: number;
}

/**
 * Start an experiment. The review date comes from the intervention's documented
 * time-to-effect, so you're never asked to judge something before it could
 * possibly have worked — and never left on it for a year without checking.
 */
export function start(db: DB, x: StartInput): number {
  const iv: Intervention | undefined = byId(x.interventionId);
  if (!iv) throw new Error(`guidance: unknown intervention "${x.interventionId}"`);
  const startedAt = x.startedAt ?? today();
  const marker = x.targetMarker ?? iv.targets[0] ?? null;
  const base = marker ? latest(db, marker) : null;
  const weeks = x.reviewWeeks ?? iv.weeksToEffect ?? null;
  const res = db.prepare(
    `INSERT INTO experiments
      (intervention_id,name,dose,target_marker,baseline_value,baseline_date,goal_value,started_at,review_at,person)
     VALUES (?,?,?,?,?,?,?,?,?,?)`
  ).run(
    iv.id, iv.name, x.dose ?? iv.dose, marker,
    base ? base.value : null, base ? base.date : null, x.goalValue ?? null,
    startedAt, weeks != null ? addWeeks(startedAt, weeks) : null, x.person ?? "owner",
  );
  return Number(res.lastInsertRowid);
}

export function stop(db: DB, id: number, reason: string, stoppedAt?: string): void {
  const at = stoppedAt ?? today();
  const e = get(db, id);
  if (!e) throw new Error(`guidance: no experiment ${id}`);
  const end = e.target_marker ? latest(db, e.target_marker) : null;
  db.prepare(
    `UPDATE experiments SET status='stopped', stopped_at=?, stop_reason=?, end_value=? WHERE id=?`
  ).run(at, reason, end ? end.value : null, id);
}

export function get(db: DB, id: number): Experiment | undefined {
  return db.prepare(`SELECT * FROM experiments WHERE id=?`).get(id) as Experiment | undefined;
}
export function list(db: DB, status?: ExpStatus): Experiment[] {
  return (status
    ? db.prepare(`SELECT * FROM experiments WHERE status=? ORDER BY started_at DESC, id DESC`).all(status)
    : db.prepare(`SELECT * FROM experiments ORDER BY started_at DESC, id DESC`).all()) as unknown as Experiment[];
}
export function active(db: DB): Experiment[] { return list(db, "active"); }

/** Experiments whose review date has arrived. Drives the notification. */
export function due(db: DB, asOf = today()): Experiment[] {
  return db.prepare(
    `SELECT * FROM experiments WHERE status='active' AND review_at IS NOT NULL AND review_at<=? ORDER BY review_at`
  ).all(asOf) as unknown as Experiment[];
}

export interface Judgement { experiment: Experiment; verdict: Verdict; note: string; delta: number | null }

/**
 * Read the target marker now and issue a verdict. Deliberately conservative:
 * if the marker hasn't been re-tested since the experiment started, the answer
 * is "unclear — no new blood work", not a guess from a trend line.
 */
export function judge(db: DB, id: number, asOf = today()): Judgement {
  const e = get(db, id);
  if (!e) throw new Error(`guidance: no experiment ${id}`);
  if (!e.target_marker) {
    return { experiment: e, verdict: "unclear", note: "No target marker was set, so there's nothing to measure.", delta: null };
  }
  const now = latest(db, e.target_marker);
  if (!now) return { experiment: e, verdict: "unclear", note: "That marker has never been measured.", delta: null };
  if (e.baseline_date && now.date <= e.baseline_date) {
    return {
      experiment: e, verdict: "unclear", delta: null,
      note: `No blood work since you started. Your next draw settles this — until then there's nothing to judge.`,
    };
  }
  const base = e.baseline_value;
  if (base == null) return { experiment: e, verdict: "unclear", note: "No baseline value was recorded.", delta: null };

  const delta = Math.round((now.value - base) * 100) / 100;
  const pct = base !== 0 ? (delta / base) * 100 : 0;
  // Lower is better for everything we currently target except testosterone.
  const higherBetter = e.target_marker === "testosterone" || e.target_marker === "hdl" || e.target_marker === "vitamin_d";
  const improved = higherBetter ? delta > 0 : delta < 0;
  const meaningful = Math.abs(pct) >= 5;

  let verdict: Verdict, note: string;
  if (!meaningful) {
    verdict = "no_effect";
    note = `${now.name} went ${base} → ${now.value} ${now.unit}. That's inside normal test-to-test variation, so this didn't do anything you can measure.`;
  } else if (improved) {
    verdict = "worked";
    note = `${now.name} went ${base} → ${now.value} ${now.unit} (${delta > 0 ? "+" : ""}${delta}). That's a real move in the right direction — though other things changed too, so it isn't proof this was the cause.`;
  } else {
    verdict = "worse";
    note = `${now.name} went ${base} → ${now.value} ${now.unit} (${delta > 0 ? "+" : ""}${delta}), the wrong way. Worth stopping and telling your doctor.`;
  }
  void asOf;
  return { experiment: e, verdict, note, delta };
}

/** Record the verdict and close the experiment out. */
export function complete(db: DB, id: number, asOf = today()): Judgement {
  const j = judge(db, id, asOf);
  if (j.verdict === "unclear") return j;
  db.prepare(
    `UPDATE experiments SET status='completed', verdict=?, verdict_note=?, end_value=? WHERE id=?`
  ).run(j.verdict, j.note, j.experiment.target_marker ? (latest(db, j.experiment.target_marker)?.value ?? null) : null, id);
  return j;
}

/* --------------------------------------------------------- the stopped log -- */

export interface StoppedRow {
  name: string; dose: string; started_at: string; stopped_at: string | null;
  reason: string | null; marker: string | null;
  baseline: number | null; end: number | null; verdict: Verdict;
}
/**
 * Everything you've tried and dropped, with the numbers. The point is that in a
 * year you'll be told about one of these again and can check whether you already
 * ran the experiment.
 */
export function stoppedLog(db: DB): StoppedRow[] {
  const rows = db.prepare(
    `SELECT * FROM experiments WHERE status IN ('stopped','completed') ORDER BY COALESCE(stopped_at, started_at) DESC, id DESC`
  ).all() as unknown as Experiment[];
  return rows.map(e => ({
    name: e.name, dose: e.dose, started_at: e.started_at, stopped_at: e.stopped_at,
    reason: e.stop_reason ?? e.verdict_note, marker: e.target_marker,
    baseline: e.baseline_value, end: e.end_value, verdict: e.verdict,
  }));
}

/** Has this been tried before? Used by the "I heard this on a podcast" box. */
export function history(db: DB, interventionId: string): Experiment[] {
  return db.prepare(`SELECT * FROM experiments WHERE intervention_id=? ORDER BY started_at`)
    .all(interventionId) as unknown as Experiment[];
}
