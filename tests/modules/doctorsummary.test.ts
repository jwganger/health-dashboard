import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { seedPanels, logDraw } from "../../app/modules/bloodwork/index.ts";
import { initNutrition } from "../../app/modules/nutrition/index.ts";
import { setWeight, setGoalWeight } from "../../app/modules/goals/index.ts";
import { addReading } from "../../app/modules/bloodpressure/index.ts";
import { ingestBody } from "../../app/modules/body/index.ts";
import { doctorSummary, doctorSummaryHtml } from "../../app/modules/doctorsummary/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); seedPanels(db); initNutrition(db); });

describe("doctor-visit summary", () => {
  it("assembles vitals, labs, body comp and BP", () => {
    setWeight(db, 243, "2026-07-01"); setWeight(db, 236, "2026-07-14");
    setGoalWeight(db, 170);
    ingestBody(db, "2026-07-14", { body_fat: 33, skeletal_muscle: 80 });
    addReading(db, { systolic: 124, diastolic: 80, pulse: 66, measured_at: "2026-07-14T08:00:00" });
    logDraw(db, {
      date: "2026-07-14", source: "Lab",
      markers: [
        { key: "triglycerides", value: 236, unit: "mg/dL", ref_low: 0, ref_high: 150 },
        { key: "hdl", value: 46, unit: "mg/dL", ref_low: 40, ref_high: 200 },
      ],
    });

    const s = doctorSummary(db, "2026-07-15");
    assert.equal(s.weight.current, 236);
    assert.equal(s.weight.goal, 170);
    assert.equal(s.labs!.date, "2026-07-14");
    assert.equal(s.labs!.markers.find(m => m.key === "triglycerides")!.flag, "high");
    assert.ok(s.bodyComp.some(m => m.name === "Body fat"));
    assert.equal(s.bp!.systolic, 124);
    // the high marker also surfaces the diet targets it drives
    assert.ok(s.dietTargets.some(t => /Fiber|Sugar/.test(t.label)));
  });

  it("renders a printable page with the key sections and flags", () => {
    setWeight(db, 236, "2026-07-14");
    logDraw(db, { date: "2026-07-14", source: "Lab", markers: [{ key: "triglycerides", value: 236, unit: "mg/dL", ref_low: 0, ref_high: 150 }] });
    const html = doctorSummaryHtml(doctorSummary(db, "2026-07-15"));
    assert.match(html, /<h1>Health summary<\/h1>/);
    assert.match(html, /Blood pressure/);
    assert.match(html, /Triglycerides/);
    assert.match(html, /HIGH/);                 // out-of-range marker is flagged
    assert.match(html, /window\.print\(\)/);    // print button present
  });

  it("escapes text so odd characters can't break the page", () => {
    setWeight(db, 200, "2026-07-14");
    logDraw(db, { date: "2026-07-14", source: 'Lab <script>"x"', markers: [{ key: "hdl", value: 50, unit: "mg/dL", ref_low: 40, ref_high: 200 }] });
    const html = doctorSummaryHtml(doctorSummary(db, "2026-07-15"));
    assert.ok(!html.includes("<script>"), "raw script tag must not survive");
    assert.match(html, /&lt;script&gt;/);
  });

  it("works with an empty database", () => {
    const s = doctorSummary(db, "2026-07-15");
    assert.equal(s.labs, null);
    assert.equal(s.bp, null);
    const html = doctorSummaryHtml(s);
    assert.match(html, /No results recorded/);
  });
});
