// Exercise — the living-room routine (docs/EXERCISE_SPEC.md).
//
// Designed 2026-08-08 with the owner, who opened the conversation with:
// "I hate exercising. It does not make me feel good, I don't enjoy any part of
// it, and the only reason we're talking about it now is that I feel that I need
// to do it."
//
// That single sentence is the design brief. Everything here optimises for
// ADHERENCE, not for training effect:
//   - Five minutes a day, Monday to Friday, weekends off — his proposal
//   - Week 1 is deliberately below capability. If it feels like nothing, correct.
//   - No gym (he won't go), no purchases (he won't buy until he's sure), no
//     floor work (getting up and down at a high body weight is its own obstacle)
//   - Progression NEVER auto-advances off a hard week; it repeats instead
//   - A missed day is a non-event. Missing Friday is nothing; quitting because
//     you missed Friday is the actual risk, so nothing in here punishes a gap.
//
// Equipment: a chair, a kitchen counter, and a part-filled water jug.
import { type DB } from "../../shared/db.ts";
import { wearableLatest } from "../wearable/index.ts";
import { todayLocal } from "../../shared/dates.ts";

export type Difficulty = "easy" | "ok" | "hard";

export interface Movement {
  key: string;
  name: string;
  /** Reps, or seconds for timed movements. */
  amount: number;
  unit: "reps" | "reps each side" | "seconds";
  how: string;
  /** What to change when it stops being hard enough, without buying anything. */
  progress: string;
}

export interface PlanWeek {
  week: number;
  rounds: number;
  minutes: number;
  movements: Movement[];
  note?: string;
}

const sitToStand = (n: number): Movement => ({
  key: "sit_to_stand", name: "Sit-to-stands", amount: n, unit: "reps",
  how: "From your chair, stand up and sit back down. Hands on your knees if you need them.",
  progress: "Slow the way down first, then stop using your hands, then use a lower chair.",
});
const counterPush = (n: number): Movement => ({
  key: "counter_pushup", name: "Counter push-ups", amount: n, unit: "reps",
  how: "Hands on the kitchen counter, feet back, lower your chest to it.",
  progress: "Move to a lower surface — counter, then a sturdy chair seat.",
});
const jugRow = (n: number): Movement => ({
  key: "jug_row", name: "Jug rows", amount: n, unit: "reps each side",
  how: "One hand braced on the chair arm, lean forward slightly, jug in the other hand, pull it to your ribs.",
  progress: "Fill the jug further. A full gallon is about 8 lb.",
});
const march = (sec: number): Movement => ({
  key: "march", name: "Marching in place", amount: sec, unit: "seconds",
  how: "Stand and lift your knees. Hold the back of a chair if you want.",
  progress: "Lift the knees higher, or go a little longer.",
});

/**
 * Twelve weeks. Reps grow before rounds do, and the jump to two rounds happens
 * only at week 7, once five minutes a day is an established habit.
 */
export const PLAN: PlanWeek[] = [
  { week: 1, rounds: 1, minutes: 4, movements: [sitToStand(5), counterPush(5), jugRow(6), march(30)],
    note: "This should feel too easy. If you finish thinking 'that was nothing', it's working as intended." },
  { week: 2, rounds: 1, minutes: 4, movements: [sitToStand(5), counterPush(5), jugRow(6), march(30)] },
  { week: 3, rounds: 1, minutes: 5, movements: [sitToStand(8), counterPush(8), jugRow(8), march(45)] },
  { week: 4, rounds: 1, minutes: 5, movements: [sitToStand(8), counterPush(8), jugRow(8), march(45)] },
  { week: 5, rounds: 1, minutes: 7, movements: [sitToStand(10), counterPush(10), jugRow(10), march(60)] },
  { week: 6, rounds: 1, minutes: 7, movements: [sitToStand(10), counterPush(10), jugRow(10), march(60)] },
  { week: 7, rounds: 2, minutes: 8, movements: [sitToStand(6), counterPush(6), jugRow(8), march(30)],
    note: "First week of two rounds, so the reps drop. Total work still goes up." },
  { week: 8, rounds: 2, minutes: 8, movements: [sitToStand(6), counterPush(6), jugRow(8), march(30)] },
  { week: 9, rounds: 2, minutes: 10, movements: [sitToStand(8), counterPush(8), jugRow(8), march(45)] },
  { week: 10, rounds: 2, minutes: 10, movements: [sitToStand(8), counterPush(8), jugRow(8), march(45)] },
  { week: 11, rounds: 2, minutes: 12, movements: [sitToStand(10), counterPush(10), jugRow(10), march(45)] },
  { week: 12, rounds: 2, minutes: 12, movements: [sitToStand(10), counterPush(10), jugRow(10), march(45)],
    note: "Twelve weeks in, this is roughly a gym session's worth of work — done in the living room, having bought nothing." },
];

export const RULES = [
  "Stop every set with two or three left in you. Never grind one out.",
  "If a week felt hard, repeat it. Repeating is normal, not failure.",
  "Miss a day and just carry on — no making it up.",
  "Stop and call your doctor for chest pressure, unusual breathlessness, or dizziness.",
];

export function initExercise(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS exercise_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE,
      plan_week INTEGER NOT NULL,
      rounds INTEGER NOT NULL DEFAULT 1,
      minutes REAL,
      difficulty TEXT NOT NULL DEFAULT 'ok' CHECK(difficulty IN ('easy','ok','hard')),
      movements TEXT NOT NULL DEFAULT '[]',
      note TEXT,
      person TEXT NOT NULL DEFAULT 'owner',
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS idx_ex_date ON exercise_sessions(date);
    CREATE TABLE IF NOT EXISTS exercise_state (k TEXT PRIMARY KEY, v TEXT);
  `);
}

const today = () => todayLocal();
const dow = (iso: string) => new Date(iso + "T12:00:00").getDay(); // 0 Sun … 6 Sat
export const isRestDay = (iso: string) => dow(iso) === 0 || dow(iso) === 6;

const getState = (db: DB, k: string): string | null => {
  const r = db.prepare(`SELECT v FROM exercise_state WHERE k=?`).get(k) as { v: string } | undefined;
  return r ? r.v : null;
};
const setState = (db: DB, k: string, v: string) =>
  db.prepare(`INSERT INTO exercise_state (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).run(k, v);

/* ------------------------------------------------------------ plan start ----
 * The plan can be restarted. A restart sets week back to 1 and moves the start
 * date, and everything that measures a run — streak, adherence, week completion
 * — counts only from that date forward.
 *
 * Old sessions are NOT deleted. They stay in the table as history; they just
 * stop counting against the new run. Restarting after a stalled attempt should
 * feel like a clean slate, not like carrying a bad record forward — but the
 * record still shouldn't be destroyed.
 */
export function startDate(db: DB): string | null { return getState(db, "start_date"); }

export function setStartDate(db: DB, iso: string): void { setState(db, "start_date", iso); }

/** Restart the whole plan from `startOn` (defaults to today). */
export function resetPlan(db: DB, opts: { startOn?: string } = {}): { startOn: string; week: number; previousSessions: number } {
  const startOn = opts.startOn ?? today();
  const previous = (db.prepare(`SELECT COUNT(*) AS c FROM exercise_sessions`).get() as { c: number }).c;
  setStartDate(db, startOn);
  setWeek(db, 1);
  return { startOn, week: 1, previousSessions: previous };
}

/** True when the plan has a start date that hasn't arrived yet. */
export function notStartedYet(db: DB, asOf = today()): boolean {
  const s = startDate(db);
  return !!s && asOf < s;
}

export function currentWeek(db: DB): number {
  const v = getState(db, "week");
  return v ? Math.min(PLAN.length, Math.max(1, parseInt(v, 10))) : 1;
}
export function setWeek(db: DB, week: number): void {
  setState(db, "week", String(Math.min(PLAN.length, Math.max(1, week))));
}
export const planFor = (week: number): PlanWeek => PLAN[Math.min(PLAN.length, Math.max(1, week)) - 1];

/* ----------------------------------------------------------------- logging -- */

export interface Session {
  id: number; date: string; plan_week: number; rounds: number; minutes: number | null;
  difficulty: Difficulty; movements: string; note: string | null; person: string;
}
export interface LogInput {
  date?: string; difficulty?: Difficulty; minutes?: number;
  /** What was actually done, if it differed from the plan. */
  movements?: Array<{ key: string; amount: number }>;
  note?: string; person?: string;
}

export function logSession(db: DB, x: LogInput = {}): { id: number; advanced: boolean; week: number } {
  const date = x.date ?? today();
  const week = currentWeek(db);
  const plan = planFor(week);
  const movements = x.movements ?? plan.movements.map(m => ({ key: m.key, amount: m.amount }));
  const res = db.prepare(
    `INSERT INTO exercise_sessions (date,plan_week,rounds,minutes,difficulty,movements,note,person)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(date) DO UPDATE SET
       difficulty=excluded.difficulty, minutes=excluded.minutes,
       movements=excluded.movements, note=excluded.note`
  ).run(date, week, plan.rounds, x.minutes ?? plan.minutes, x.difficulty ?? "ok",
        JSON.stringify(movements), x.note ?? null, x.person ?? "owner");
  const advanced = maybeAdvance(db, week);
  return { id: Number(res.lastInsertRowid), advanced, week: currentWeek(db) };
}

/** Sessions for a plan week, counting only the current run (see `resetPlan`). */
export function sessionsForWeek(db: DB, week: number): Session[] {
  const from = startDate(db) ?? "0000-01-01";
  return db.prepare(`SELECT * FROM exercise_sessions WHERE plan_week=? AND date>=? ORDER BY date`)
    .all(week, from) as unknown as Session[];
}

/**
 * Advance only when a week has been genuinely completed AND didn't feel hard.
 *
 * "Completed" is 4 of 5 weekdays, not 5 — one miss must not cost a week, or the
 * plan punishes exactly the thing it should absorb. If most sessions were logged
 * "hard", the week REPEATS. Nothing here ever advances off a hard week.
 */
export function maybeAdvance(db: DB, week: number): boolean {
  const s = sessionsForWeek(db, week);
  if (s.length < 4) return false;
  if (week >= PLAN.length) return false;
  const hard = s.filter(x => x.difficulty === "hard").length;
  if (hard > s.length / 2) return false;
  setWeek(db, week + 1);
  return true;
}

/* -------------------------------------------------------------- what's today */

export interface TodayView {
  date: string; rest: boolean; done: boolean; week: number;
  plan: PlanWeek; rules: string[];
  streak: number; thisWeekDone: number;
  startsOn: string | null;
  notStarted: boolean;
  message: string;
}

export function todayView(db: DB, asOf = today()): TodayView {
  const week = currentWeek(db);
  const plan = planFor(week);
  const rest = isRestDay(asOf);
  const done = !!db.prepare(`SELECT 1 FROM exercise_sessions WHERE date=?`).get(asOf);
  const thisWeekDone = sessionsForWeek(db, week).length;
  const st = streak(db, asOf);
  const startsOn = startDate(db);
  const notStarted = notStartedYet(db, asOf);

  let message: string;
  if (notStarted) message = `Starts ${startsOn}. Nothing to do until then.`;
  else if (rest) message = "Weekend — nothing scheduled. That's part of the plan, not a day off from it.";
  else if (done) message = `Done. ${st} in a row.`;
  else if (week === 1 && thisWeekDone === 0) message = "First one. It should feel too easy — that's the point.";
  else message = `About ${plan.minutes} minutes. Stop each set with two or three left in you.`;

  return { date: asOf, rest, done, week, plan, rules: RULES, streak: st, thisWeekDone, startsOn, notStarted, message };
}

/**
 * Consecutive weekdays with a session, ignoring weekends. Deliberately forgiving:
 * weekends don't break it, because breaking a streak on a scheduled rest day
 * would be both wrong and demoralising.
 */
export function streak(db: DB, asOf = today()): number {
  const from = startDate(db);
  let n = 0;
  let d = new Date(asOf + "T12:00:00");
  // Don't punish "today, not yet done" — start counting from the last weekday
  // that has passed if today isn't logged.
  const has = (iso: string) => !!db.prepare(`SELECT 1 FROM exercise_sessions WHERE date=?`).get(iso);
  if (!has(asOf)) d = new Date(d.getTime() - 86400000);
  for (let i = 0; i < 400; i++) {
    const iso = d.toISOString().slice(0, 10);
    if (from && iso < from) break;          // the previous run doesn't carry over
    if (isRestDay(iso)) { d = new Date(d.getTime() - 86400000); continue; }
    if (!has(iso)) break;
    n++;
    d = new Date(d.getTime() - 86400000);
  }
  return n;
}

export interface Adherence { weekdays: number; done: number; pct: number }
export function adherence(db: DB, days = 28, asOf = today()): Adherence {
  const windowStart = new Date(new Date(asOf + "T12:00:00").getTime() - days * 86400000)
    .toISOString().slice(0, 10);
  // Never measure adherence against days before the plan started — a restart
  // would otherwise show a terrible percentage on day one, which is the exact
  // moment it matters least and discourages most.
  const from = startDate(db);
  const start = from && from > windowStart ? from : windowStart;
  let weekdays = 0;
  for (let d = new Date(start + "T12:00:00"); d.toISOString().slice(0, 10) <= asOf; d = new Date(d.getTime() + 86400000)) {
    if (!isRestDay(d.toISOString().slice(0, 10))) weekdays++;
  }
  const done = (db.prepare(
    `SELECT COUNT(*) AS c FROM exercise_sessions WHERE date>=? AND date<=?`
  ).get(start, asOf) as { c: number }).c;
  return { weekdays, done, pct: weekdays ? Math.round((done / weekdays) * 100) : 0 };
}

export function history(db: DB, limit = 30): Session[] {
  return db.prepare(`SELECT * FROM exercise_sessions ORDER BY date DESC LIMIT ?`)
    .all(limit) as unknown as Session[];
}

/* -------------------------------------------------------------- step target -- */

export interface StepTarget {
  baseline: number | null; target: number | null; latest: number | null;
  explanation: string;
}
/**
 * "Whatever your Garmin says you average now, add a thousand."
 * Set off HIS number, never off a number from the internet.
 */
export function stepTarget(db: DB, asOf = today()): StepTarget {
  // The Garmin puller runs every ~20 minutes and appends a NEW reading each
  // time, so a single day holds dozens of rows with a climbing step count.
  // Group by day and take the MAX — that row is the day's total. (An earlier
  // version took `LIMIT 28` rows, which was the last few HOURS, not 28 days,
  // and produced a baseline far below reality.)
  const rows = db.prepare(
    `SELECT MAX(r.value) AS v, substr(r.measured_at,1,10) AS d
     FROM readings r JOIN definitions df ON df.id=r.definition_id
     WHERE df.key='w_steps' AND substr(r.measured_at,1,10)<=?
     GROUP BY d ORDER BY d DESC LIMIT 28`
  ).all(asOf) as Array<{ v: number; d: string }>;
  if (rows.length < 7) {
    return {
      baseline: null, target: null, latest: rows[0]?.v ?? null,
      explanation: "Needs about a week of step data before it sets a target off your own average rather than a generic one.",
    };
  }
  const baseline = Math.round(rows.reduce((a, r) => a + r.v, 0) / rows.length);
  const target = Math.round((baseline + 1000) / 100) * 100;
  return {
    baseline, target, latest: rows[0].v,
    explanation: `You've averaged ${baseline.toLocaleString()} steps. Target is ${target.toLocaleString()} — about ten minutes more walking. Once that's automatic, add another thousand.`,
  };
}

/* ------------------------------------------------------------------ summary -- */

export interface ExerciseSummary {
  today: TodayView; adherence: Adherence; steps: StepTarget;
  week: number; totalWeeks: number; sessions: number; startsOn: string | null;
}
export function summary(db: DB, asOf = today()): ExerciseSummary {
  const from = startDate(db) ?? "0000-01-01";
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM exercise_sessions WHERE date>=?`)
    .get(from) as { c: number }).c;
  return {
    today: todayView(db, asOf), adherence: adherence(db, 28, asOf), steps: stepTarget(db, asOf),
    week: currentWeek(db), totalWeeks: PLAN.length, sessions: total, startsOn: startDate(db),
  };
}

export { wearableLatest };
