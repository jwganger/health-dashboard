import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB, insertDefinition, insertReading } from "../../app/shared/db.ts";
import { seedPanels } from "../../app/modules/bloodwork/index.ts";
import { addMed, addSupplement, stop, current, history, suggestFromLabs } from "../../app/modules/meds-supplements/index.ts";
import { DISCLAIMER } from "../../app/modules/meds-supplements/suggestions.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); seedPanels(db); });

function lowVitD(db: DB) {
  const def = db.prepare("SELECT id FROM definitions WHERE key='vitamin_d'").get() as { id: number };
  insertReading(db, { definition_id: def.id, event_id: null, value: 18, unit: "ng/mL", measured_at: "2026-06-01", ref_low: 30, ref_high: 100, ref_source: "Quest" });
}

describe("slice 8 — meds/supplements + suggestions", () => {
  it("adds a med, then stopping keeps history but drops it from current", () => {
    const id = addMed(db, { name: "Atorvastatin", dose: "20 mg", start_date: "2026-01-01" });
    assert.equal(current(db, "2026-06-01").length, 1);
    stop(db, id, "2026-03-01");
    assert.equal(current(db, "2026-06-01").length, 0); // off current list
    assert.equal(history(db).length, 1);               // never hard-deleted
  });

  it("a low marker yields a sourced suggestion with form, dose-range, and disclaimer", () => {
    lowVitD(db);
    const { suggestions } = suggestFromLabs(db, "2026-06-01");
    assert.equal(suggestions.length, 1);
    const s = suggestions[0];
    assert.match(s.compound, /D3/);                    // exact compound + form
    assert.ok(s.typical_dose_range.length > 0);        // a RANGE, not a personal dose
    assert.match(s.source, /ods\.od\.nih\.gov/);       // NIH source
    assert.equal(s.disclaimer, DISCLAIMER);            // "confirm with your doctor" framing
    assert.ok(s.quality_markers.includes("USP-verified"));
  });

  it("does NOT name a specific brand or a personal dose", () => {
    lowVitD(db);
    const s = suggestFromLabs(db, "2026-06-01").suggestions[0];
    // dose text is framed as RDA/typical range and clinician-guided, never "take N every day"
    assert.match(s.typical_dose_range, /RDA|clinician|typical/i);
    assert.doesNotMatch(JSON.stringify(s), /Nature Made|NOW Foods|Thorne|purchase this|buy this/i);
  });

  it("skips suggestions for something already supplemented", () => {
    lowVitD(db);
    addSupplement(db, { name: "Vitamin D3 2000 IU", dose: "2000 IU", start_date: "2026-05-01" });
    const { suggestions, notes } = suggestFromLabs(db, "2026-06-01");
    assert.equal(suggestions.length, 0);
    assert.ok(notes.some(n => /already supplemented/i.test(n)));
  });

  it("in-range markers produce no suggestion", () => {
    const def = db.prepare("SELECT id FROM definitions WHERE key='vitamin_d'").get() as { id: number };
    insertReading(db, { definition_id: def.id, event_id: null, value: 45, unit: "ng/mL", measured_at: "2026-06-01", ref_low: 30, ref_high: 100, ref_source: "Quest" });
    assert.equal(suggestFromLabs(db, "2026-06-01").suggestions.length, 0);
  });
});
