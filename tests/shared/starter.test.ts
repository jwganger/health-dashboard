import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB, getDefinitionByKey, latestReading } from "../../app/shared/db.ts";
import { loadStarter } from "../../app/shared/starter.ts";
import { evaluateAll } from "../../app/modules/goals/index.ts";

const OWNER = {
  definitions: [{ key: "weight", name: "Weight", unit: "lb", category: "body" }],
  readings: [{ definition_key: "weight", value: 240, unit: "lb", measured_at: "2026-06-11" }],
  targets: [{ kind: "body" as const, definition_key: "weight", label: "Goal weight", target_value: 175, direction: "decrease" as const }],
};

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

describe("starter data — current weight + goal", () => {
  it("loads weight 240 and goal 175; goal shows the 65 lb gap", () => {
    assert.equal(loadStarter(db, OWNER).applied, true);
    assert.equal(latestReading(db, getDefinitionByKey(db, "weight")!.id)!.value, 240);
    const goal = evaluateAll(db, "2026-06-11").find(g => g.target.label === "Goal weight")!;
    assert.equal(goal.current, 240);
    assert.equal(goal.gap, 65);     // 240 - 175
    assert.equal(goal.met, false);
  });
  it("is idempotent (second load does nothing)", () => {
    loadStarter(db, OWNER);
    assert.equal(loadStarter(db, OWNER).applied, false);
    assert.equal(evaluateAll(db, "2026-06-11").length, 1); // not duplicated
  });
});
