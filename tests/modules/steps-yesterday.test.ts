// "Steps yesterday: 544" when Garmin said 5,663 (2026-09-29). The coach took the
// latest reading — today's early-morning running count — and called it
// yesterday. Steps are now a day's MAX, for the day named.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../../app/shared/db.ts";
import { bootstrap } from "../../app/backend/app.ts";
import { ingestWearable, stepsForDay } from "../../app/modules/wearable/index.ts";
import * as coach from "../../app/modules/guidance/coach.ts";

test("coach reports yesterday's full total, and today's so far separately", () => {
  const db = openDb(":memory:");
  bootstrap(db);
  for (const v of [900, 3100, 5663]) ingestWearable(db, "2026-09-28", { steps: v });
  ingestWearable(db, "2026-09-29", { steps: 544 });
  assert.equal(stepsForDay(db, "2026-09-28"), 5663);
  const line = coach.direction(db, "2026-09-29").lines.find(l => /^Steps/.test(l.text))!;
  assert.equal(line.text, "Steps yesterday: 5,663. Today so far: 544.");
});

test("yesterday breakdown: totals are the day's max, Body Battery high/low", async () => {
  const { dayBreakdown } = await import("../../app/modules/wearable/index.ts");
  const db = openDb(":memory:");
  bootstrap(db);
  ingestWearable(db, "2026-09-28", { steps: 3661, calories: 2100, body_battery: 80, distance_m: 2000 });
  ingestWearable(db, "2026-09-28", { steps: 5663, calories: 2500, body_battery: 15, resting_hr: 62 });
  ingestWearable(db, "2026-09-29", { steps: 500, body_battery: 40 });
  const y = dayBreakdown(db, "2026-09-28");
  assert.equal(y.steps, 5663);
  assert.equal(y.calories, 2500);
  assert.equal(y.bb_high, 80);
  assert.equal(y.bb_low, 15);
  assert.equal(y.resting_hr, 62);
  assert.equal(y.distance_mi, 1.24);
});
