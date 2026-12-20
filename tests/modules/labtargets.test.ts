import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { seedPanels, logDraw } from "../../app/modules/bloodwork/index.ts";
import { initNutrition, logMeal } from "../../app/modules/nutrition/index.ts";
import { addReading } from "../../app/modules/bloodpressure/index.ts";
import { labTargets } from "../../app/modules/labtargets/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); seedPanels(db); initNutrition(db); });

const trigHigh = (v = 236) => logDraw(db, {
  date: "2026-07-14", source: "Lab",
  markers: [{ key: "triglycerides", value: v, unit: "mg/dL", ref_low: 0, ref_high: 150 }],
});

describe("bloodwork -> daily nutrition targets", () => {
  it("no labs, no targets (nothing is invented)", () => {
    const t = labTargets(db, "2026-07-15");
    assert.equal(t.targets.length, 0);
    assert.equal(t.drivers.length, 0);
  });

  it("high triglycerides drive a sugar cap and a fiber floor, with the reason", () => {
    trigHigh();
    const t = labTargets(db, "2026-07-15");
    assert.equal(t.drawDate, "2026-07-14");
    const sugar = t.targets.find(x => x.key === "sugar")!;
    const fiber = t.targets.find(x => x.key === "fiber")!;
    assert.equal(sugar.direction, "max"); assert.equal(sugar.target, 50);
    assert.equal(fiber.direction, "min"); assert.equal(fiber.target, 30);
    assert.match(sugar.because[0], /Triglycerides is high \(236 mg\/dL\)/);
  });

  it("measures today's food against the targets", () => {
    trigHigh();
    logMeal(db, { date: "2026-07-15", name: "day", totals: { kcal: 600, protein_g: 20, sugar_g: 62, fiber_g: 9 } });
    const t = labTargets(db, "2026-07-15");
    const sugar = t.targets.find(x => x.key === "sugar")!;
    const fiber = t.targets.find(x => x.key === "fiber")!;
    assert.equal(sugar.today, 62); assert.equal(sugar.onTrack, false); // over the 50 g cap
    assert.equal(fiber.today, 9);  assert.equal(fiber.onTrack, false); // under the 30 g floor
  });

  it("an in-range marker drives nothing", () => {
    logDraw(db, { date: "2026-07-14", source: "Lab", markers: [{ key: "triglycerides", value: 120, unit: "mg/dL", ref_low: 0, ref_high: 150 }] });
    assert.equal(labTargets(db, "2026-07-15").targets.length, 0);
  });

  it("the strictest cap wins when two markers disagree", () => {
    logDraw(db, {
      date: "2026-07-14", source: "Lab",
      markers: [
        { key: "triglycerides", value: 236, unit: "mg/dL", ref_low: 0, ref_high: 150 }, // sugar <= 50
        { key: "ldl", value: 160, unit: "mg/dL", ref_low: 0, ref_high: 100 },           // sugar <= 60
      ],
    });
    const sugar = labTargets(db, "2026-07-15").targets.find(x => x.key === "sugar")!;
    assert.equal(sugar.target, 50);          // strictest
    assert.equal(sugar.because.length, 2);   // both markers credited
  });

  it("elevated blood pressure tightens sodium", () => {
    addReading(db, { systolic: 145, diastolic: 92, measured_at: "2026-07-15T08:00:00" });
    const t = labTargets(db, "2026-07-15");
    const sodium = t.targets.find(x => x.key === "sodium")!;
    assert.equal(sodium.target, 1500);
    assert.match(sodium.because[0], /Blood pressure is Stage 2/);
  });
});
