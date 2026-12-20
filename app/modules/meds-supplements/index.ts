// Meds & supplements module (BUILD_SPEC §6). DURATION entries; active vs stopped;
// never hard-delete. Plus lab-triggered supplement suggestions (§6.2).
import {
  type DB, insertDuration, stopDuration, activeDurations, listDurations,
  getDefinitionByKey, latestReading,
} from "../../shared/db.ts";
import type { Duration } from "../../shared/types.ts";
import { SUPPLEMENT_KB, decorate, type Suggestion } from "./suggestions.ts";
import { flagFor } from "../bloodwork/index.ts";

export function addMed(db: DB, x: { name: string; dose: string; start_date: string; notes?: string | null }): number {
  return insertDuration(db, { name: x.name, kind: "med", dose: x.dose, start_date: x.start_date, end_date: null, notes: x.notes ?? null });
}
export function addSupplement(db: DB, x: { name: string; dose: string; start_date: string; notes?: string | null }): number {
  return insertDuration(db, { name: x.name, kind: "supplement", dose: x.dose, start_date: x.start_date, end_date: null, notes: x.notes ?? null });
}
export function stop(db: DB, id: number, endDate: string): void { stopDuration(db, id, endDate); }
export function current(db: DB, asOf: string): Duration[] { return activeDurations(db, asOf); }
export function history(db: DB): Duration[] { return listDurations(db); }

// Active supplements feed the planner / suppress duplicate suggestions (§6.1/§6.2).
export function activeSupplements(db: DB, asOf: string): Duration[] {
  return activeDurations(db, asOf).filter(d => d.kind === "supplement");
}

export interface SuggestionResult { suggestions: Suggestion[]; notes: string[]; }

// Triggered by labs: scan latest readings, flag out-of-range markers, map to KB.
// Skip anything already being supplemented (note it instead).
export function suggestFromLabs(db: DB, asOf: string): SuggestionResult {
  const taking = activeSupplements(db, asOf).map(s => s.name.toLowerCase());
  const suggestions: Suggestion[] = [];
  const notes: string[] = [];
  for (const entry of SUPPLEMENT_KB) {
    const def = getDefinitionByKey(db, entry.trigger_marker);
    if (!def) continue;
    const last = latestReading(db, def.id);
    if (!last) continue;
    const flag = flagFor(last.value, last.ref_low, last.ref_high);
    if (flag !== entry.condition) continue; // only when out of range in the matching direction
    const already = taking.some(name => entry.taken_keywords.some(k => name.includes(k)));
    if (already) { notes.push(`${entry.compound.split(" (")[0]} already supplemented — not re-suggesting (${def.name} is low).`); continue; }
    suggestions.push(decorate(entry));
  }
  if (suggestions.length === 0 && notes.length === 0)
    notes.push("No out-of-range markers matched a sourced supplement suggestion.");
  return { suggestions, notes };
}
