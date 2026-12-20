// The five core shapes (BUILD_SPEC §2.2). Each install = one person, so no
// person column (per-person installs are separate DBs, §8.2).
export type ISO = string; // 'YYYY-MM-DD' or full ISO timestamp

export interface Definition {
  id: number; key: string; name: string; unit: string; category: string;
  // default range is INFORMATIONAL ONLY. Authoritative range lives on the READING.
  default_low: number | null; default_high: number | null;
  notes: string | null; created_at: string;
}
export type NewDefinition = Omit<Definition, "id" | "created_at">;

export type EventType = "blood_draw" | "meal" | "visit" | "weigh_in" | "activity" | "other";
export interface HealthEvent {
  id: number; type: EventType | string; occurred_at: ISO; source: string;
  notes: string | null; created_at: string;
}
export type NewEvent = Omit<HealthEvent, "id" | "created_at">;

export interface Reading {
  id: number; definition_id: number; event_id: number | null;
  value: number; unit: string; measured_at: ISO;
  // AUTHORITATIVE reference range — stored per reading (§2.2 critical rule).
  ref_low: number | null; ref_high: number | null; ref_source: string | null;
  created_at: string;
}
export type NewReading = Omit<Reading, "id" | "created_at">;

export type DurationKind = "med" | "supplement";
export interface Duration {
  id: number; name: string; kind: DurationKind; dose: string;
  start_date: ISO; end_date: ISO | null; // null end = active
  notes: string | null; created_at: string;
}
export type NewDuration = Omit<Duration, "id" | "created_at">;

export type TargetKind = "body" | "lab" | "habit";
export type TargetDirection = "increase" | "decrease" | "maintain" | "within_range" | "days_since";
export interface Target {
  id: number; kind: TargetKind; definition_id: number | null; label: string;
  target_value: number | null; direction: TargetDirection;
  range_low: number | null; range_high: number | null;
  start_date: ISO | null; // for days_since milestones (e.g. quit date)
  created_at: string;
}
export type NewTarget = Omit<Target, "id" | "created_at">;
