import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB, readingsForEvent, listDefinitions } from "../../app/shared/db.ts";
import { seedPanels, logDraw, usualMarkers, getDraw, listDraws, flagFor } from "../../app/modules/bloodwork/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

describe("slice 4 — bloodwork", () => {
  it("seeds standard panels as DEFINITIONs", () => {
    const added = seedPanels(db);
    assert.ok(added >= 25);
    assert.ok(listDefinitions(db, "lipid").some(d => d.key === "ldl"));
    assert.equal(seedPanels(db), 0); // idempotent
  });

  it("logs a draw and the markers persist with per-reading ranges", () => {
    seedPanels(db);
    const ev = logDraw(db, {
      date: "2026-06-01", source: "Quest",
      markers: [
        { key: "ldl", value: 128, ref_low: 0, ref_high: 100 },
        { key: "hdl", value: 55, ref_low: 40, ref_high: 60 },
        { key: "glucose", value: 92, ref_low: 70, ref_high: 99 },
      ],
    });
    assert.equal(readingsForEvent(db, ev).length, 3);
    const view = getDraw(db, ev)!;
    assert.equal(view.markers.find(m => m.key === "ldl")!.flag, "high");   // 128 > 100
    assert.equal(view.markers.find(m => m.key === "hdl")!.flag, "in_range");
    assert.equal(view.markers.find(m => m.key === "glucose")!.flag, "in_range");
  });

  it("remembers usual markers after a draw", () => {
    seedPanels(db);
    // before any draw: falls back to core panels
    assert.ok(usualMarkers(db).includes("ldl"));
    logDraw(db, { date: "2026-06-01", source: "Quest", markers: [
      { key: "ldl", value: 120 }, { key: "hba1c", value: 5.4 },
    ]});
    const usual = usualMarkers(db);
    assert.deepEqual(new Set(usual), new Set(["ldl", "hba1c"]));
    assert.equal(listDraws(db).length, 1);
  });

  it("lets the user add an unusual marker not in the seed", () => {
    seedPanels(db);
    const ev = logDraw(db, { date: "2026-06-01", source: "Quest", markers: [
      { key: "lp_a", value: 30, name: "Lipoprotein(a)", unit: "nmol/L", ref_low: 0, ref_high: 75 },
    ]});
    const view = getDraw(db, ev)!;
    assert.equal(view.markers[0].name, "Lipoprotein(a)");
    assert.equal(view.markers[0].flag, "in_range");
  });

  it("flagFor handles open-ended and unknown ranges", () => {
    assert.equal(flagFor(50, 60, null), "low");
    assert.equal(flagFor(70, 60, null), "in_range"); // open upper bound
    assert.equal(flagFor(5, null, null), "unknown");
  });
});
