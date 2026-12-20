import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { status, setSettings, getSettings } from "../../app/modules/smoking/index.ts";
import { createTarget } from "../../app/modules/goals/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

describe("smoke-free tracker", () => {
  it("computes days, cigarettes avoided, and money saved", () => {
    setSettings(db, { quitDate: "2026-05-21", cigsPerDay: 20, pricePerPack: 8, cigsPerPack: 20 });
    const s = status(db, "2026-06-20"); // 30 days later
    assert.equal(s.started, true);
    assert.equal(s.daysSmokeFree, 30);
    assert.equal(s.cigsAvoided, 600);          // 20/day * 30
    assert.equal(s.moneySaved, 240);           // (20/20)*8*30
  });

  it("marks recovery milestones reached vs upcoming", () => {
    setSettings(db, { quitDate: "2026-05-21" });
    const t = status(db, "2026-06-20").timeline; // 30 days
    assert.equal(t.find(m => m.when === "20 minutes")!.reached, true);
    assert.equal(t.find(m => m.when === "1–9 months")!.reached, true);  // days:30
    assert.equal(t.find(m => m.when === "1 year")!.reached, false);
  });

  it("treats a future quit date as not-yet-started", () => {
    setSettings(db, { quitDate: "2026-07-02" });
    const s = status(db, "2026-06-20");
    assert.equal(s.started, false);
    assert.equal(s.daysSmokeFree, null);
    assert.equal(s.moneySaved, null);
  });

  it("keeps the days_since milestone (Today card) in sync with the quit date", () => {
    setSettings(db, { quitDate: "2026-05-21" });
    const row = db.prepare("SELECT start_date AS d FROM targets WHERE direction='days_since'").get() as { d: string };
    assert.equal(row.d, "2026-05-21");
  });

  it("falls back to an existing days_since milestone for the quit date", () => {
    createTarget(db, { kind: "habit", definition_id: null, label: "Days smoke-free", target_value: null, direction: "days_since", range_low: null, range_high: null, start_date: "2026-06-01" });
    assert.equal(getSettings(db).quitDate, "2026-06-01");
  });
});
