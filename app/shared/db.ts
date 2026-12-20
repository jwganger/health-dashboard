import { DatabaseSync } from "node:sqlite";
import { SCHEMA } from "./schema.ts";
import type {
  Definition, NewDefinition, HealthEvent, NewEvent, Reading, NewReading,
  Duration, NewDuration, Target, NewTarget, ISO,
} from "./types.ts";

export type DB = DatabaseSync;
const n = (v: number | bigint) => Number(v);

export function openDb(path = ":memory:"): DB {
  const db = new DatabaseSync(path);
  db.exec(SCHEMA);
  return db;
}

/* ---- DEFINITION ---- */
export function insertDefinition(db: DB, d: NewDefinition): number {
  const r = db.prepare(
    `INSERT INTO definitions (key,name,unit,category,default_low,default_high,notes)
     VALUES (?,?,?,?,?,?,?)`
  ).run(d.key, d.name, d.unit, d.category, d.default_low ?? null, d.default_high ?? null, d.notes ?? null);
  return n(r.lastInsertRowid);
}
export function getDefinition(db: DB, id: number): Definition | undefined {
  return db.prepare(`SELECT * FROM definitions WHERE id=?`).get(id) as Definition | undefined;
}
export function getDefinitionByKey(db: DB, key: string): Definition | undefined {
  return db.prepare(`SELECT * FROM definitions WHERE key=?`).get(key) as Definition | undefined;
}
export function listDefinitions(db: DB, category?: string): Definition[] {
  return (category
    ? db.prepare(`SELECT * FROM definitions WHERE category=? ORDER BY name`).all(category)
    : db.prepare(`SELECT * FROM definitions ORDER BY category,name`).all()) as unknown as Definition[];
}

/* ---- EVENT ---- */
export function insertEvent(db: DB, e: NewEvent): number {
  const r = db.prepare(
    `INSERT INTO events (type,occurred_at,source,notes) VALUES (?,?,?,?)`
  ).run(e.type, e.occurred_at, e.source, e.notes ?? null);
  return n(r.lastInsertRowid);
}
export function getEvent(db: DB, id: number): HealthEvent | undefined {
  return db.prepare(`SELECT * FROM events WHERE id=?`).get(id) as HealthEvent | undefined;
}

/* ---- READING ---- */
export function insertReading(db: DB, x: NewReading): number {
  const r = db.prepare(
    `INSERT INTO readings (definition_id,event_id,value,unit,measured_at,ref_low,ref_high,ref_source)
     VALUES (?,?,?,?,?,?,?,?)`
  ).run(x.definition_id, x.event_id ?? null, x.value, x.unit, x.measured_at,
        x.ref_low ?? null, x.ref_high ?? null, x.ref_source ?? null);
  return n(r.lastInsertRowid);
}
export function getReading(db: DB, id: number): Reading | undefined {
  return db.prepare(`SELECT * FROM readings WHERE id=?`).get(id) as Reading | undefined;
}
export function readingsForEvent(db: DB, eventId: number): Reading[] {
  return db.prepare(`SELECT * FROM readings WHERE event_id=? ORDER BY id`).all(eventId) as unknown as Reading[];
}
export function readingsForDefinition(db: DB, definitionId: number): Reading[] {
  return db.prepare(
    `SELECT * FROM readings WHERE definition_id=? ORDER BY measured_at`
  ).all(definitionId) as unknown as Reading[];
}
export function latestReading(db: DB, definitionId: number): Reading | undefined {
  return db.prepare(
    `SELECT * FROM readings WHERE definition_id=? ORDER BY measured_at DESC, id DESC LIMIT 1`
  ).get(definitionId) as Reading | undefined;
}

/* ---- DURATION (meds/supplements) ---- */
export function insertDuration(db: DB, d: NewDuration): number {
  const r = db.prepare(
    `INSERT INTO durations (name,kind,dose,start_date,end_date,notes) VALUES (?,?,?,?,?,?)`
  ).run(d.name, d.kind, d.dose, d.start_date, d.end_date ?? null, d.notes ?? null);
  return n(r.lastInsertRowid);
}
// Never hard-delete: stopping a med just sets its end_date (§6.1).
export function stopDuration(db: DB, id: number, endDate: ISO): void {
  db.prepare(`UPDATE durations SET end_date=? WHERE id=?`).run(endDate, id);
}
export function listDurations(db: DB): Duration[] {
  return db.prepare(`SELECT * FROM durations ORDER BY start_date`).all() as unknown as Duration[];
}
// "Active" = started on/before asOf and not yet stopped. end_date is the day it
// stops being taken (exclusive), so stopping a med today drops it from the
// current list today (not tomorrow).
export function activeDurations(db: DB, asOf: ISO): Duration[] {
  return db.prepare(
    `SELECT * FROM durations WHERE start_date<=? AND (end_date IS NULL OR end_date>?) ORDER BY name`
  ).all(asOf, asOf) as unknown as Duration[];
}

/* ---- TARGET ---- */
export function insertTarget(db: DB, t: NewTarget): number {
  const r = db.prepare(
    `INSERT INTO targets (kind,definition_id,label,target_value,direction,range_low,range_high,start_date)
     VALUES (?,?,?,?,?,?,?,?)`
  ).run(t.kind, t.definition_id ?? null, t.label, t.target_value ?? null, t.direction,
        t.range_low ?? null, t.range_high ?? null, t.start_date ?? null);
  return n(r.lastInsertRowid);
}
export function listTargets(db: DB): Target[] {
  return db.prepare(`SELECT * FROM targets ORDER BY id`).all() as unknown as Target[];
}
export function getTarget(db: DB, id: number): Target | undefined {
  return db.prepare(`SELECT * FROM targets WHERE id=?`).get(id) as Target | undefined;
}
export function updateTargetValue(db: DB, id: number, value: number): void {
  db.prepare(`UPDATE targets SET target_value=? WHERE id=?`).run(value, id);
}
