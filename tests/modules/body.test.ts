import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { ingestBody, bodyLatest } from "../../app/modules/body/index.ts";
import { weightStats } from "../../app/modules/goals/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

describe("body composition (Index S2 scale)", () => {
  it("ingests the full set and reports latest, ordered fat→muscle→water→bone→BMI", () => {
    const n = ingestBody(db, "2026-07-02", { body_fat: 31.2, skeletal_muscle: 78.4, body_water: 50.3, bone_mass: 7.9, bmi: 34.6 });
    assert.equal(n, 5);
    const s = bodyLatest(db);
    assert.equal(s.connected, true);
    assert.ok(s.updated);
    assert.deepEqual(s.metrics.map(m => m.key), ["body_fat", "skeletal_muscle", "body_water", "bone_mass", "bmi"]);
    const fat = s.metrics.find(m => m.key === "body_fat")!;
    assert.equal(fat.value, 31.2);
    assert.equal(fat.unit, "%");
  });

  it("treats the newest weigh-in as current", () => {
    ingestBody(db, "2026-07-02", { body_fat: 31.2 });
    ingestBody(db, "2026-07-09", { body_fat: 30.6 }); // a week later, down
    const s = bodyLatest(db);
    assert.equal(s.metrics.find(m => m.key === "body_fat")!.value, 30.6);
    assert.equal(s.metrics[0].measured_at, "2026-07-09");
  });

  it("reports not-connected before any scale data", () => {
    const s = bodyLatest(db);
    assert.equal(s.connected, false);
    assert.equal(s.metrics.length, 0);
    assert.match(s.note, /Index S2/);
  });

  it("does not collide with the weight definition or wearable metrics", () => {
    ingestBody(db, "2026-07-02", { bmi: 34.6 });
    // body defs are namespaced body_*; ensure a 'weight' reading is untouched
    const defs = db.prepare("SELECT key FROM definitions WHERE category='body_comp'").all() as Array<{ key: string }>;
    assert.ok(defs.every(d => d.key.startsWith("body_")));
  });

  it("routes the scale weight into the weight stream, not body composition", () => {
    const n = ingestBody(db, "2026-07-02", { weight: 240.4, body_fat: 31.2 });
    assert.equal(n, 2);
    assert.equal(weightStats(db).current, 240.4);                     // shows as current weight
    assert.ok(!bodyLatest(db).metrics.some(m => m.key === "weight")); // not a body-comp metric
  });

  it("is idempotent per day — repeated pulls replace, not duplicate", () => {
    ingestBody(db, "2026-07-02", { weight: 240, body_fat: 31 });
    ingestBody(db, "2026-07-02", { weight: 239, body_fat: 30 }); // same day, newer reading
    assert.equal(weightStats(db).current, 239);                  // newest wins
    const count = (key: string) => (db.prepare(
      "SELECT COUNT(*) AS n FROM readings r JOIN definitions d ON d.id=r.definition_id WHERE d.key=?"
    ).get(key) as { n: number }).n;
    assert.equal(count("weight"), 1);          // one weigh-in for the day
    assert.equal(count("body_body_fat"), 1);   // one body-fat row for the day
  });
});
