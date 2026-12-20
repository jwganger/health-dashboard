// Per-person starter data loader. The DATA is per-person (config/starter.json,
// e.g. the owner's first weigh-in + goal weight); the LOADER is reusable (app/).
// Idempotent: applies once per database (guarded by a meta flag).
import { type DB, getDefinitionByKey, insertDefinition, insertReading, insertDuration, insertTarget } from "./db.ts";
import type { TargetDirection, TargetKind, DurationKind } from "./types.ts";

export interface StarterData {
  definitions?: Array<{ key: string; name: string; unit: string; category: string; default_low?: number | null; default_high?: number | null; notes?: string | null }>;
  readings?: Array<{ definition_key: string; value: number; unit: string; measured_at: string; ref_low?: number | null; ref_high?: number | null; ref_source?: string | null }>;
  durations?: Array<{ name: string; kind: DurationKind; dose: string; start_date: string; end_date?: string | null; notes?: string | null }>;
  targets?: Array<{ kind: TargetKind; definition_key?: string | null; label: string; target_value?: number | null; direction: TargetDirection; range_low?: number | null; range_high?: number | null; start_date?: string | null }>;
}

export function loadStarter(db: DB, starter: StarterData): { applied: boolean } {
  db.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`);
  if (db.prepare(`SELECT v FROM meta WHERE k='starter_loaded'`).get()) return { applied: false };
  for (const d of starter.definitions ?? [])
    if (!getDefinitionByKey(db, d.key)) insertDefinition(db, { key: d.key, name: d.name, unit: d.unit, category: d.category, default_low: d.default_low ?? null, default_high: d.default_high ?? null, notes: d.notes ?? null });
  for (const r of starter.readings ?? []) {
    const def = getDefinitionByKey(db, r.definition_key); if (!def) continue;
    insertReading(db, { definition_id: def.id, event_id: null, value: r.value, unit: r.unit, measured_at: r.measured_at, ref_low: r.ref_low ?? null, ref_high: r.ref_high ?? null, ref_source: r.ref_source ?? "manual" });
  }
  for (const u of starter.durations ?? [])
    insertDuration(db, { name: u.name, kind: u.kind, dose: u.dose, start_date: u.start_date, end_date: u.end_date ?? null, notes: u.notes ?? null });
  for (const t of starter.targets ?? []) {
    const defId = t.definition_key ? (getDefinitionByKey(db, t.definition_key)?.id ?? null) : null;
    insertTarget(db, { kind: t.kind, definition_id: defId, label: t.label, target_value: t.target_value ?? null, direction: t.direction, range_low: t.range_low ?? null, range_high: t.range_high ?? null, start_date: t.start_date ?? null });
  }
  db.prepare(`INSERT INTO meta (k,v) VALUES ('starter_loaded', datetime('now'))`).run();
  return { applied: true };
}
