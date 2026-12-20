// Bloodwork module (BUILD_SPEC §3). Manual panel entry: a draw = EVENT, each
// marker = READING, reference range stored per-reading. Remembers usual markers.
import {
  type DB, insertDefinition, getDefinitionByKey, insertEvent, insertReading,
  readingsForEvent, getEvent,
} from "../../shared/db.ts";
import { STANDARD_PANELS } from "./panels.ts";
export { STANDARD_PANELS } from "./panels.ts";

export type RangeFlag = "low" | "high" | "in_range" | "unknown";
export function flagFor(value: number, low: number | null, high: number | null): RangeFlag {
  if (low == null && high == null) return "unknown";
  if (low != null && value < low) return "low";
  if (high != null && value > high) return "high";
  return "in_range";
}

export function seedPanels(db: DB): number {
  let added = 0;
  for (const m of STANDARD_PANELS) {
    if (!getDefinitionByKey(db, m.key)) {
      insertDefinition(db, { key: m.key, name: m.name, unit: m.unit, category: m.category, default_low: m.default_low, default_high: m.default_high, notes: null });
      added++;
    }
  }
  return added;
}

export interface MarkerEntry {
  key: string; value: number; unit?: string;
  ref_low?: number | null; ref_high?: number | null; ref_source?: string | null;
  name?: string; // used only if the marker is new (user adds something unusual)
}
export interface DrawInput { date: string; source: string; notes?: string | null; markers: MarkerEntry[]; }

export function logDraw(db: DB, input: DrawInput): number {
  const eventId = insertEvent(db, { type: "blood_draw", occurred_at: input.date, source: input.source, notes: input.notes ?? null });
  for (const m of input.markers) {
    let def = getDefinitionByKey(db, m.key);
    if (!def) {
      insertDefinition(db, { key: m.key, name: m.name ?? m.key, unit: m.unit ?? "", category: "other", default_low: null, default_high: null, notes: null });
      def = getDefinitionByKey(db, m.key)!;
    }
    insertReading(db, {
      definition_id: def.id, event_id: eventId, value: m.value, unit: m.unit ?? def.unit,
      measured_at: input.date, ref_low: m.ref_low ?? null, ref_high: m.ref_high ?? null,
      ref_source: m.ref_source ?? input.source,
    });
  }
  return eventId;
}

// Usual markers = keys the user has entered in past draws; fallback to the core
// lipid+metabolic panels so the very first draw is still ~10 minutes (§3).
export function usualMarkers(db: DB): string[] {
  const rows = db.prepare(
    `SELECT DISTINCT d.key AS key FROM readings r
     JOIN definitions d ON d.id = r.definition_id
     JOIN events e ON e.id = r.event_id
     WHERE e.type = 'blood_draw'`
  ).all() as { key: string }[];
  if (rows.length) return rows.map(r => r.key);
  return STANDARD_PANELS.filter(p => p.category === "lipid" || p.category === "metabolic").map(p => p.key);
}

export interface DrawMarkerView {
  key: string; name: string; value: number; unit: string;
  ref_low: number | null; ref_high: number | null; flag: RangeFlag;
  prev_value: number | null; delta: number | null; // vs the immediately previous draw
}
export interface DrawView { event_id: number; date: string; source: string; markers: DrawMarkerView[]; }

export function getDraw(db: DB, eventId: number): DrawView | undefined {
  const ev = getEvent(db, eventId);
  if (!ev) return undefined;
  // prev_value = same marker's value from the most recent earlier blood draw → "since last" delta.
  const rows = db.prepare(
    `SELECT d.key AS key, d.name AS name, r.value AS value, r.unit AS unit,
            r.ref_low AS ref_low, r.ref_high AS ref_high,
            (SELECT r2.value FROM readings r2 JOIN events e2 ON e2.id = r2.event_id
             WHERE r2.definition_id = d.id AND e2.type='blood_draw' AND e2.occurred_at < ?
             ORDER BY e2.occurred_at DESC, r2.id DESC LIMIT 1) AS prev_value
     FROM readings r JOIN definitions d ON d.id = r.definition_id
     WHERE r.event_id = ? ORDER BY d.category, d.name`
  ).all(ev.occurred_at, eventId) as Array<{ key: string; name: string; value: number; unit: string; ref_low: number | null; ref_high: number | null; prev_value: number | null }>;
  return {
    event_id: eventId, date: ev.occurred_at, source: ev.source,
    markers: rows.map(r => ({
      key: r.key, name: r.name, value: r.value, unit: r.unit, ref_low: r.ref_low, ref_high: r.ref_high,
      flag: flagFor(r.value, r.ref_low, r.ref_high),
      prev_value: r.prev_value,
      delta: r.prev_value != null ? Math.round((r.value - r.prev_value) * 100) / 100 : null,
    })),
  };
}

// One marker's full history across all draws (oldest→newest), for the trend chart.
export interface MarkerHistoryPoint { date: string; value: number; ref_low: number | null; ref_high: number | null; flag: RangeFlag; }
export interface MarkerHistory { key: string; name: string; unit: string; points: MarkerHistoryPoint[]; }
export function markerHistory(db: DB, key: string): MarkerHistory | undefined {
  const def = getDefinitionByKey(db, key);
  if (!def) return undefined;
  const rows = db.prepare(
    `SELECT r.value AS value, r.measured_at AS date, r.ref_low AS ref_low, r.ref_high AS ref_high
     FROM readings r JOIN events e ON e.id = r.event_id
     WHERE r.definition_id = ? AND e.type='blood_draw' ORDER BY r.measured_at, r.id`
  ).all(def.id) as Array<{ value: number; date: string; ref_low: number | null; ref_high: number | null }>;
  return { key, name: def.name, unit: def.unit, points: rows.map(r => ({ date: r.date, value: r.value, ref_low: r.ref_low, ref_high: r.ref_high, flag: flagFor(r.value, r.ref_low, r.ref_high) })) };
}

export function listDraws(db: DB): Array<{ id: number; date: string; source: string; marker_count: number }> {
  return db.prepare(
    `SELECT e.id AS id, e.occurred_at AS date, e.source AS source,
            (SELECT COUNT(*) FROM readings r WHERE r.event_id = e.id) AS marker_count
     FROM events e WHERE e.type='blood_draw' ORDER BY e.occurred_at DESC`
  ).all() as Array<{ id: number; date: string; source: string; marker_count: number }>;
}
