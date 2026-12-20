// Notifications (docs/GUIDANCE_SPEC.md §8) — how the dashboard reaches the
// phone instead of waiting to be opened.
//
// The hard constraint, agreed with the owner: A COUPLE A DAY. Too many and it
// gets muted inside a week, and then the whole coaching idea dies quietly. So
// the daily cap is enforced here in the queue, not left to the sender's
// judgement, and low-priority items are dropped rather than deferred (a deferred
// nudge about yesterday's fibre is worthless).
//
// Delivery is via ntfy (https://ntfy.sh) — a topic URL, no account, works over
// Tailscale to a self-hosted server or to ntfy.sh. Configure NTFY_URL in
// config/.env. With no URL set, notifications still queue and appear on the
// dashboard; nothing breaks.
import { type DB } from "../../shared/db.ts";
import { drift, direction, type Tone } from "./coach.ts";
import { criticalValues } from "./labs.ts";
import { todayLocal } from "../../shared/dates.ts";

export const DAILY_CAP = 2;

export function initNotify(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      dedupe_key TEXT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 3,
      for_date TEXT NOT NULL,
      sent_at TEXT,
      read_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS idx_notif_date ON notifications(for_date);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_dedupe ON notifications(for_date, dedupe_key);
  `);
}

export interface Notification {
  id: number; kind: string; dedupe_key: string | null; title: string; body: string;
  priority: number; for_date: string; sent_at: string | null; read_at: string | null;
}

const today = () => todayLocal();

/** Priority 1 = critical (never capped), 2 = important, 3 = routine. */
export function queue(
  db: DB,
  x: { kind: string; title: string; body: string; priority?: number; dedupeKey?: string; forDate?: string },
): number | null {
  const forDate = x.forDate ?? today();
  const priority = x.priority ?? 3;
  // Critical always goes. Everything else respects the cap.
  if (priority > 1) {
    const used = (db.prepare(
      `SELECT COUNT(*) AS c FROM notifications WHERE for_date=? AND priority>1`
    ).get(forDate) as { c: number }).c;
    if (used >= DAILY_CAP) return null;
  }
  try {
    const res = db.prepare(
      `INSERT INTO notifications (kind,dedupe_key,title,body,priority,for_date) VALUES (?,?,?,?,?,?)`
    ).run(x.kind, x.dedupeKey ?? null, x.title, x.body, priority, forDate);
    return Number(res.lastInsertRowid);
  } catch {
    return null; // dedupe collision — already queued today
  }
}

export function pending(db: DB): Notification[] {
  return db.prepare(`SELECT * FROM notifications WHERE sent_at IS NULL ORDER BY priority, id`)
    .all() as unknown as Notification[];
}
export function recent(db: DB, limit = 20): Notification[] {
  return db.prepare(`SELECT * FROM notifications ORDER BY id DESC LIMIT ?`).all(limit) as unknown as Notification[];
}
export function markSent(db: DB, id: number): void {
  db.prepare(`UPDATE notifications SET sent_at=datetime('now') WHERE id=?`).run(id);
}
export function markRead(db: DB, id: number): void {
  db.prepare(`UPDATE notifications SET read_at=datetime('now') WHERE id=?`).run(id);
}

/* ------------------------------------------------------------ composition -- */

const toneToPriority = (t: Tone) => (t === "urgent" ? 1 : t === "warn" ? 2 : 3);

/**
 * Decide what's worth saying today. Run on a schedule (morning) and after a
 * lab draw. Returns what it queued so it's testable without sending anything.
 */
export function composeDaily(db: DB, asOf = today()): Notification[] {
  const queued: number[] = [];

  // 1. Critical values bypass everything, including the cap.
  for (const c of criticalValues(db)) {
    const id = queue(db, {
      kind: "critical", priority: 1, dedupeKey: `critical_${c.key}`, forDate: asOf,
      title: "Check this with a doctor", body: c.message,
    });
    if (id) queued.push(id);
  }

  // 2. The morning direction — one message, the plan for the day.
  const d = direction(db, asOf);
  const body = d.lines.slice(0, 3).map(l => l.text).join(" ");
  const id = queue(db, {
    kind: "direction", priority: 2, dedupeKey: "direction", forDate: asOf,
    title: d.headline, body,
  });
  if (id) queued.push(id);

  // 3. At most one drift nudge, the most serious one.
  const worst = drift(db, asOf).sort((a, b) => toneToPriority(a.severity) - toneToPriority(b.severity))[0];
  if (worst) {
    const id2 = queue(db, {
      kind: "drift", priority: toneToPriority(worst.severity), dedupeKey: `drift_${worst.key}`, forDate: asOf,
      title: worst.text, body: worst.because,
    });
    if (id2) queued.push(id2);
  }

  return queued.length
    ? db.prepare(`SELECT * FROM notifications WHERE id IN (${queued.map(() => "?").join(",")})`)
        .all(...queued) as unknown as Notification[]
    : [];
}

/* --------------------------------------------------------------- delivery -- */

type FetchLike = (url: string, init?: any) => Promise<{ ok: boolean; status: number }>;

/**
 * Push anything pending. Network is injected so this is testable offline.
 * With no NTFY_URL configured it marks nothing sent and reports that plainly —
 * the notifications still show on the dashboard.
 */
export async function deliver(
  db: DB,
  opts: { url?: string; fetchFn?: FetchLike } = {},
): Promise<{ sent: number; skipped: number; reason?: string }> {
  const url = opts.url ?? process.env.NTFY_URL;
  const items = pending(db);
  if (!url) return { sent: 0, skipped: items.length, reason: "NTFY_URL not configured — notifications are queued and visible on the dashboard only" };
  const f = opts.fetchFn ?? ((globalThis as any).fetch as FetchLike);
  let sent = 0, skipped = 0;
  for (const n of items) {
    try {
      const res = await f(url, {
        method: "POST",
        headers: { Title: n.title, Priority: n.priority === 1 ? "urgent" : n.priority === 2 ? "high" : "default" },
        body: n.body,
      });
      if (res.ok) { markSent(db, n.id); sent++; } else skipped++;
    } catch { skipped++; }
  }
  return { sent, skipped };
}
