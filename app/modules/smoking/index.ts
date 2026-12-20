// Smoke-free tracker. Days since quit + money saved + cigarettes not smoked, plus
// the standard health-recovery timeline. Habit details are user-editable (and carry
// to a second person's install). Setting the quit date here also keeps the goals
// "days_since" milestone (shown on the Today card) in sync.
import { type DB } from "../../shared/db.ts";
import { todayLocal } from "../../shared/dates.ts";

const DAY = 86400000;
const todayISO = () => todayLocal();
const dayNum = (iso: string) => Math.floor(Date.parse(iso + "T00:00:00Z") / DAY);

function meta(db: DB, k: string): string | null {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  return (db.prepare(`SELECT v FROM meta WHERE k=?`).get(k) as { v: string } | undefined)?.v ?? null;
}
function setMeta(db: DB, k: string, v: string): void {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  db.prepare(`INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).run(k, v);
}

/* ------------------------------------------------------------------ pause --
 * Smoking is the one tracker where a relapse must not destroy the record.
 * Pausing ARCHIVES the completed quit period into `smoke_attempts` and removes
 * the days_since milestone (which is what surfaces it on the Today card, the
 * goals list and the summary), so it disappears from the daily view without
 * losing a day of the history. Resuming starts a fresh period and leaves the
 * archived one intact — the previous quit still happened.
 */
export interface Attempt { id: number; quit_date: string; ended_at: string | null; days: number | null; note: string | null }

function initAttempts(db: DB): void {
  db.exec(`CREATE TABLE IF NOT EXISTS smoke_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    quit_date TEXT NOT NULL,
    ended_at TEXT,
    days INTEGER,
    note TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
}

export function isPaused(db: DB): boolean { return meta(db, "smoke_paused") != null; }
export function pausedSince(db: DB): string | null { return meta(db, "smoke_paused"); }

export function listAttempts(db: DB): Attempt[] {
  initAttempts(db);
  return db.prepare(`SELECT * FROM smoke_attempts ORDER BY quit_date DESC`).all() as unknown as Attempt[];
}

/** Pause tracking. `on` is the day smoking resumed; defaults to today. */
export function pause(db: DB, opts: { on?: string; note?: string } = {}): { archivedDays: number | null } {
  initAttempts(db);
  const on = opts.on ?? todayISO();
  const s = getSettings(db);
  let archivedDays: number | null = null;
  if (s.quitDate) {
    archivedDays = Math.max(0, dayNum(on) - dayNum(s.quitDate));
    db.prepare(`INSERT INTO smoke_attempts (quit_date, ended_at, days, note) VALUES (?,?,?,?)`)
      .run(s.quitDate, on, archivedDays, opts.note ?? null);
  }
  setMeta(db, "smoke_paused", on);
  // Removing the milestone is what makes it vanish from the Today card, the
  // goals list and the morning summary without editing four other modules.
  db.prepare(`DELETE FROM targets WHERE direction='days_since'`).run();
  return { archivedDays };
}

/** Resume tracking with a new quit date. The archived period stays. */
export function resume(db: DB, quitDate?: string): void {
  const d = quitDate ?? todayISO();
  db.prepare(`DELETE FROM meta WHERE k='smoke_paused'`).run();
  setSettings(db, { quitDate: d });
}

export interface SmokingSettings { quitDate: string | null; cigsPerDay: number | null; pricePerPack: number | null; cigsPerPack: number }
export function getSettings(db: DB): SmokingSettings {
  // quit date falls back to the existing days_since milestone (from config/profile.json).
  let quitDate = meta(db, "smoke_quit_date");
  if (!quitDate) {
    quitDate = (db.prepare(`SELECT start_date AS d FROM targets WHERE direction='days_since' ORDER BY id LIMIT 1`).get() as { d: string | null } | undefined)?.d ?? null;
  }
  const cpd = meta(db, "smoke_cigs_per_day");
  const ppp = meta(db, "smoke_price_per_pack");
  const cpp = meta(db, "smoke_cigs_per_pack");
  return {
    quitDate,
    cigsPerDay: cpd != null ? Number(cpd) : null,
    pricePerPack: ppp != null ? Number(ppp) : null,
    cigsPerPack: cpp != null ? Number(cpp) : 20,
  };
}

export interface SmokingInput { quitDate?: string; cigsPerDay?: number | null; pricePerPack?: number | null; cigsPerPack?: number }
export function setSettings(db: DB, s: SmokingInput): void {
  if (s.quitDate !== undefined && s.quitDate) {
    setMeta(db, "smoke_quit_date", s.quitDate);
    // keep the goals days_since milestone (Today card) pointed at the same date
    const res = db.prepare(`UPDATE targets SET start_date=? WHERE direction='days_since'`).run(s.quitDate);
    if (res.changes === 0) db.prepare(`INSERT INTO targets (kind, definition_id, label, target_value, direction, range_low, range_high, start_date) VALUES ('habit', NULL, 'Days smoke-free', NULL, 'days_since', NULL, NULL, ?)`).run(s.quitDate);
  }
  if (s.cigsPerDay !== undefined && s.cigsPerDay != null) setMeta(db, "smoke_cigs_per_day", String(s.cigsPerDay));
  if (s.pricePerPack !== undefined && s.pricePerPack != null) setMeta(db, "smoke_price_per_pack", String(s.pricePerPack));
  if (s.cigsPerPack !== undefined && s.cigsPerPack) setMeta(db, "smoke_cigs_per_pack", String(s.cigsPerPack));
}

// Standard health-recovery timeline (CDC / American Cancer Society).
export interface Milestone { days: number; when: string; text: string; reached: boolean }
const TIMELINE: Array<Omit<Milestone, "reached">> = [
  { days: 0, when: "20 minutes", text: "Heart rate and blood pressure drop." },
  { days: 0, when: "12 hours", text: "Carbon monoxide in your blood returns to normal." },
  { days: 14, when: "2–12 weeks", text: "Circulation improves and lung function increases." },
  { days: 30, when: "1–9 months", text: "Coughing and shortness of breath decrease." },
  { days: 365, when: "1 year", text: "Excess risk of coronary heart disease is half a smoker's." },
  { days: 1825, when: "5 years", text: "Stroke risk can fall to that of a non-smoker." },
  { days: 3650, when: "10 years", text: "Risk of dying from lung cancer is about half a smoker's." },
  { days: 5475, when: "15 years", text: "Risk of coronary heart disease is that of a non-smoker." },
];

export interface SmokingStatus {
  settings: SmokingSettings;
  started: boolean;          // quit date set and in the past
  paused: boolean;
  pausedSince: string | null;
  attempts: Attempt[];
  daysSmokeFree: number | null;
  cigsAvoided: number | null;
  moneySaved: number | null; // in the user's currency unit
  timeline: Milestone[];
}
export function status(db: DB, asOf?: string): SmokingStatus {
  const date = asOf ?? todayISO();
  const settings = getSettings(db);
  const paused = isPaused(db);
  if (paused) {
    // Nothing is computed while paused — no counters, no timeline progress, no
    // "you were on 47 days" reminder. The history is kept in `attempts`.
    return {
      settings, started: false, paused: true, pausedSince: pausedSince(db),
      attempts: listAttempts(db), daysSmokeFree: null, cigsAvoided: null, moneySaved: null,
      timeline: TIMELINE.map(m => ({ ...m, reached: false })),
    };
  }
  const started = settings.quitDate != null && dayNum(settings.quitDate) <= dayNum(date);
  const daysSmokeFree = started ? dayNum(date) - dayNum(settings.quitDate as string) : null;
  const cigsAvoided = (daysSmokeFree != null && settings.cigsPerDay) ? settings.cigsPerDay * daysSmokeFree : null;
  const moneySaved = (daysSmokeFree != null && settings.cigsPerDay && settings.pricePerPack)
    ? Math.round((settings.cigsPerDay / settings.cigsPerPack) * settings.pricePerPack * daysSmokeFree * 100) / 100
    : null;
  const timeline = TIMELINE.map(m => ({ ...m, reached: daysSmokeFree != null && daysSmokeFree >= m.days }));
  return {
    settings, started, paused: false, pausedSince: null, attempts: listAttempts(db),
    daysSmokeFree, cigsAvoided, moneySaved, timeline,
  };
}
