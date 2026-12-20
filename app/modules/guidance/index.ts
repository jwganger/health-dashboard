// Guidance — the layer that turns the dashboard from a ledger into a coach.
// See app/modules/guidance/README.md and docs/GUIDANCE_SPEC.md.
import { type DB } from "../../shared/db.ts";
import { initExperiments } from "./experiments.ts";
import { initNotify } from "./notify.ts";

export * from "./evidence.ts";
export * from "./labs.ts";
export * as experiments from "./experiments.ts";
export * as notify from "./notify.ts";
export * from "./coach.ts";

export function initGuidance(db: DB): void {
  initExperiments(db);
  initNotify(db);
}
