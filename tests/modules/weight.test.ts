import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { setWeight, setGoalWeight, evaluateAll, weightStats } from "../../app/modules/goals/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

describe("editable current + goal weight → 'to go' recomputes", () => {
  it("sets current weight and goal; gap = current - goal", () => {
    setWeight(db, 240);
    setGoalWeight(db, 175);
    const w = evaluateAll(db, "2026-06-19").find(g => g.target.kind === "body");
    assert.ok(w, "a body weight target exists");
    assert.equal(w.current, 240);
    assert.equal(w.target.target_value, 175);
    assert.equal(w.gap, 65);
  });

  it("updating current and goal changes the gap; goal updates in place (no duplicate target)", () => {
    setWeight(db, 240); setGoalWeight(db, 175);
    setWeight(db, 270);       // a new weigh-in becomes 'current'
    setGoalWeight(db, 160);   // changed goal
    const body = evaluateAll(db, "2026-06-19").filter(g => g.target.kind === "body");
    assert.equal(body.length, 1);                 // updated in place, not duplicated
    assert.equal(body[0].current, 270);
    assert.equal(body[0].target.target_value, 160);
    assert.equal(body[0].gap, 110);
  });

  it("works alongside the starter-loaded weight target (updates it, no second target)", () => {
    // Simulate the live Pi: a pre-existing body target + reading, like config/starter.json.
    setWeight(db, 300); setGoalWeight(db, 175);
    setGoalWeight(db, 145);   // user edits goal again
    setWeight(db, 295);       // and logs a new weight
    const body = evaluateAll(db, "2026-06-19").filter(g => g.target.kind === "body");
    assert.equal(body.length, 1);
    assert.equal(body[0].current, 295);
    assert.equal(body[0].target.target_value, 145);
    assert.equal(body[0].gap, 150);
  });
});

describe("weightStats — lost so far, time, and average per day", () => {
  it("computes lost, days (first day at highest → latest), and per-day rate", () => {
    setWeight(db, 300, "2026-05-01");
    setWeight(db, 240, "2026-06-01");
    setWeight(db, 295, "2026-06-10"); // a small bump, still the latest weigh-in
    const s = weightStats(db);
    assert.equal(s.highest, 300);
    assert.equal(s.current, 295);
    assert.equal(s.lost, 5);
    assert.equal(s.days, 40);         // May 1 → Jun 10
    assert.equal(s.perDay, 0.13);     // 5 / 40 = 0.125 → 0.13
  });

  it("uses the FIRST day you were at your highest when the high repeats", () => {
    setWeight(db, 300, "2026-04-01");
    setWeight(db, 300, "2026-04-15");
    setWeight(db, 270, "2026-06-20");
    assert.equal(weightStats(db).days, 80); // Apr 1, not Apr 15
  });

  it("returns nulls (no divide-by-zero) before there are two dated weigh-ins", () => {
    assert.deepEqual(weightStats(db), { current: null, highest: null, lost: null, days: null, perDay: null });
    setWeight(db, 250, "2026-06-20");
    const s = weightStats(db);
    assert.equal(s.lost, 0);
    assert.equal(s.days, null);
    assert.equal(s.perDay, null);
  });
});
