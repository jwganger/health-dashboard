// Pausing the smoke-free tracker.
//
// The requirement: the owner asked for the smoke-free section to be put on
// pause for a while, without losing the record of the quit.
//
// The property that matters most: a relapse must NEVER destroy the record of a
// quit that actually happened. Pause archives, it does not delete.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { setSettings, status, pause, resume, isPaused, listAttempts } from "../../app/modules/smoking/index.ts";
import { evaluateAll } from "../../app/modules/goals/index.ts";
import { morningSummary } from "../../app/modules/summary/index.ts";
import { doctorSummary } from "../../app/modules/doctorsummary/index.ts";

let db: DB;
beforeEach(() => {
  db = openDb(":memory:");
  setSettings(db, { quitDate: "2026-07-02", cigsPerDay: 20, pricePerPack: 9, cigsPerPack: 20 });
});

describe("before pausing", () => {
  it("counts days, cigarettes and money", () => {
    const s = status(db, "2026-08-01");
    assert.equal(s.paused, false);
    assert.equal(s.daysSmokeFree, 30);
    assert.equal(s.cigsAvoided, 600);
    assert.ok(s.moneySaved && s.moneySaved > 0);
  });
});

describe("pausing", () => {
  it("archives the quit period instead of deleting it", () => {
    const r = pause(db, { on: "2026-08-13" });
    assert.equal(r.archivedDays, 42);
    const past = listAttempts(db);
    assert.equal(past.length, 1);
    assert.equal(past[0].quit_date, "2026-07-02");
    assert.equal(past[0].ended_at, "2026-08-13");
    assert.equal(past[0].days, 42);
  });

  it("stops counting entirely — no counters, no timeline progress", () => {
    pause(db, { on: "2026-08-13" });
    const s = status(db, "2026-09-01");
    assert.equal(s.paused, true);
    assert.equal(s.pausedSince, "2026-08-13");
    assert.equal(s.daysSmokeFree, null);
    assert.equal(s.cigsAvoided, null);
    assert.equal(s.moneySaved, null);
    assert.ok(s.timeline.every(m => !m.reached), "no milestone should read as reached while paused");
  });

  it("removes it from the goals list and the morning summary", () => {
    assert.ok(evaluateAll(db, "2026-08-13").some(g => /smoke/i.test(g.target.label)));
    pause(db, { on: "2026-08-13" });
    assert.equal(evaluateAll(db, "2026-08-13").some(g => /smoke/i.test(g.target.label)), false);
    const sum = morningSummary(db, "2026-08-13");
    assert.equal(sum.metrics.some(m => m.key === "smoke_free"), false);
    assert.equal(sum.insights.some(i => /smoke/i.test(i)), false);
  });

  it("keeps the doctor summary honest — it is written for a physician", () => {
    pause(db, { on: "2026-08-13" });
    const d = doctorSummary(db, "2026-08-13");
    assert.equal(d.smokeFreeDays, null);
    assert.match(d.smokingStatus ?? "", /Currently smoking/);
    assert.match(d.smokingStatus ?? "", /previous quit lasted 42 days/);
  });

  it("is safe to pause with no quit date ever set", () => {
    const fresh = openDb(":memory:");
    const r = pause(fresh, { on: "2026-08-13" });
    assert.equal(r.archivedDays, null);
    assert.equal(isPaused(fresh), true);
  });
});

describe("resuming", () => {
  it("starts a fresh count and keeps the archived quit", () => {
    pause(db, { on: "2026-08-13" });
    resume(db, "2026-09-01");
    assert.equal(isPaused(db), false);
    const s = status(db, "2026-09-11");
    assert.equal(s.paused, false);
    assert.equal(s.daysSmokeFree, 10);
    assert.equal(s.attempts.length, 1, "the previous quit still happened and is still recorded");
    assert.equal(s.attempts[0].days, 42);
  });

  it("puts the milestone back on the dashboard", () => {
    pause(db, { on: "2026-08-13" });
    resume(db, "2026-09-01");
    assert.ok(evaluateAll(db, "2026-09-11").some(g => /smoke/i.test(g.target.label)));
  });

  it("survives a pause → resume → pause cycle without losing history", () => {
    pause(db, { on: "2026-08-13" });
    resume(db, "2026-09-01");
    pause(db, { on: "2026-09-20" });
    const past = listAttempts(db);
    assert.equal(past.length, 2);
    assert.deepEqual(past.map(a => a.days).sort((a, b) => (a ?? 0) - (b ?? 0)), [19, 42]);
  });
});

describe("the pause flag is authoritative, not the row", () => {
  it("hides the milestone even if a days_since row gets recreated", () => {
    pause(db, { on: "2026-08-13" });
    // setSettings recreates the row when none exists — this is the path that put
    // "Days smoke-free" back on the dashboard after the owner asked for it gone.
    setSettings(db, { quitDate: "2026-07-02" });
    assert.ok(
      db.prepare(`SELECT 1 FROM targets WHERE direction='days_since'`).get(),
      "the row is back, which is exactly the scenario being defended against",
    );
    assert.equal(evaluateAll(db, "2026-08-13").some(g => /smoke/i.test(g.target.label)), false,
      "paused must win over the row existing");
    assert.equal(morningSummary(db, "2026-08-13").metrics.some(m => m.key === "smoke_free"), false);
  });

  it("still shows other targets normally while paused", () => {
    pause(db, { on: "2026-08-13" });
    const all = evaluateAll(db, "2026-08-13");
    assert.equal(all.some(g => g.target.direction === "days_since"), false);
  });
});
