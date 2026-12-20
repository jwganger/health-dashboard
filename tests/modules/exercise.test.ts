// Gating tests for the exercise module.
//
// The properties that matter are all about ADHERENCE, because the owner opened
// the design conversation with "I hate exercising… the only reason we're talking
// about it is that I feel I need to do it." So the tests below mostly prove that
// the plan is forgiving: one missed day costs nothing, weekends don't break a
// streak, and a hard week repeats instead of advancing.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import {
  initExercise, PLAN, planFor, currentWeek, setWeek, logSession, todayView,
  streak, adherence, isRestDay, stepTarget, summary, sessionsForWeek, RULES,
  resetPlan, history,
} from "../../app/modules/exercise/index.ts";
import { ingestWearable } from "../../app/modules/wearable/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initExercise(db); });

// 2026-08-10 is a Monday.
const MON = "2026-08-10", TUE = "2026-08-11", WED = "2026-08-12",
      THU = "2026-08-13", FRI = "2026-08-14", SAT = "2026-08-15", SUN = "2026-08-16";

describe("the plan itself", () => {
  it("is twelve weeks and starts deliberately easy", () => {
    assert.equal(PLAN.length, 12);
    const w1 = planFor(1);
    assert.equal(w1.rounds, 1);
    assert.ok(w1.minutes <= 5, "week one must fit in about five minutes");
    assert.match(w1.note ?? "", /too easy/);
  });

  it("has no floor work — everything is done standing or from a chair", () => {
    const keys = PLAN.flatMap(w => w.movements.map(m => m.key));
    for (const bad of ["plank", "situp", "crunch", "burpee", "pushup_floor"])
      assert.ok(!keys.includes(bad), `${bad} requires getting on the floor`);
    assert.deepEqual([...new Set(keys)], ["sit_to_stand", "counter_pushup", "jug_row", "march"]);
  });

  it("grows reps before it grows rounds", () => {
    assert.equal(planFor(6).rounds, 1);
    assert.equal(planFor(7).rounds, 2);
    // Reps drop when rounds double, so the jump isn't brutal.
    assert.ok(planFor(7).movements[0].amount < planFor(6).movements[0].amount);
  });

  it("gives every movement a way to get harder without buying anything", () => {
    for (const w of PLAN) for (const m of w.movements) {
      assert.ok(m.progress.length > 10, `${m.key} has no progression`);
      assert.ok(m.how.length > 10, `${m.key} has no instructions`);
    }
  });

  it("carries the safety rule about chest pressure", () => {
    assert.ok(RULES.some(r => /chest pressure/.test(r)));
  });
});

describe("weekends are scheduled, not skipped", () => {
  it("knows which days are rest days", () => {
    assert.equal(isRestDay(SAT), true);
    assert.equal(isRestDay(SUN), true);
    assert.equal(isRestDay(MON), false);
  });

  it("says so on the day rather than showing an empty plan", () => {
    const v = todayView(db, SAT);
    assert.equal(v.rest, true);
    assert.match(v.message, /part of the plan, not a day off from it/);
  });
});

describe("progression only rewards a week that actually went fine", () => {
  it("advances after four of five weekdays", () => {
    assert.equal(currentWeek(db), 1);
    for (const d of [MON, TUE, WED]) logSession(db, { date: d, difficulty: "ok" });
    assert.equal(currentWeek(db), 1, "three sessions is not a week");
    const res = logSession(db, { date: THU, difficulty: "ok" });
    assert.equal(res.advanced, true);
    assert.equal(currentWeek(db), 2);
  });

  it("does not cost you a week for one missed day", () => {
    for (const d of [MON, TUE, THU, FRI]) logSession(db, { date: d, difficulty: "ok" });
    assert.equal(currentWeek(db), 2, "missing Wednesday must not block progression");
  });

  it("REPEATS the week when most sessions felt hard", () => {
    for (const d of [MON, TUE, WED, THU]) logSession(db, { date: d, difficulty: "hard" });
    assert.equal(currentWeek(db), 1, "a hard week must never auto-advance");
    assert.equal(sessionsForWeek(db, 1).length, 4);
  });

  it("advances when it was hard only some of the time", () => {
    logSession(db, { date: MON, difficulty: "hard" });
    logSession(db, { date: TUE, difficulty: "ok" });
    logSession(db, { date: WED, difficulty: "easy" });
    logSession(db, { date: THU, difficulty: "ok" });
    assert.equal(currentWeek(db), 2);
  });

  it("stops at week 12 rather than running off the end", () => {
    setWeek(db, 12);
    for (const d of [MON, TUE, WED, THU, FRI]) logSession(db, { date: d, difficulty: "easy" });
    assert.equal(currentWeek(db), 12);
    assert.equal(planFor(99).week, 12);
  });

  it("logging the same day twice updates rather than duplicating", () => {
    logSession(db, { date: MON, difficulty: "hard" });
    logSession(db, { date: MON, difficulty: "easy" });
    const s = sessionsForWeek(db, 1);
    assert.equal(s.length, 1);
    assert.equal(s[0].difficulty, "easy");
  });
});

describe("streaks are forgiving on purpose", () => {
  it("counts consecutive weekdays", () => {
    for (const d of [MON, TUE, WED]) logSession(db, { date: d });
    assert.equal(streak(db, WED), 3);
  });

  it("is not broken by the weekend", () => {
    for (const d of [THU, FRI]) logSession(db, { date: d });
    logSession(db, { date: "2026-08-17" });         // the following Monday
    assert.equal(streak(db, "2026-08-17"), 3, "Sat/Sun must not break a streak");
  });

  it("does not punish a day that simply hasn't happened yet", () => {
    for (const d of [MON, TUE]) logSession(db, { date: d });
    assert.equal(streak(db, WED), 2, "today being unlogged should not zero the streak");
  });

  it("breaks on a genuinely missed weekday", () => {
    logSession(db, { date: MON });
    logSession(db, { date: WED });
    assert.equal(streak(db, WED), 1);
  });
});

describe("adherence over a month", () => {
  it("measures against weekdays only", () => {
    for (const d of [MON, TUE, WED, THU, FRI]) logSession(db, { date: d });
    const a = adherence(db, 28, FRI);
    assert.ok(a.weekdays >= 19 && a.weekdays <= 21, `got ${a.weekdays} weekdays`);
    assert.equal(a.done, 5);
    assert.ok(a.pct > 0);
  });
});

describe("step target comes from his own average", () => {
  it("refuses to invent a target without enough data", () => {
    const s = stepTarget(db, FRI);
    assert.equal(s.target, null);
    assert.match(s.explanation, /off your own average rather than a generic one/);
  });

  it("adds a thousand to the measured baseline", () => {
    for (let i = 0; i < 14; i++) {
      const d = new Date(Date.UTC(2026, 6, 28 + i)).toISOString().slice(0, 10);
      ingestWearable(db, d, { steps: 4000 });
    }
    const s = stepTarget(db, FRI);
    assert.equal(s.baseline, 4000);
    assert.equal(s.target, 5000);
    assert.match(s.explanation, /about ten minutes more walking/);
  });
});

describe("today's view", () => {
  it("frames the first session as deliberately easy", () => {
    const v = todayView(db, MON);
    assert.equal(v.done, false);
    assert.equal(v.week, 1);
    assert.match(v.message, /should feel too easy/);
    assert.equal(v.plan.movements.length, 4);
  });

  it("confirms once it's done and reports the streak", () => {
    logSession(db, { date: MON });
    const v = todayView(db, MON);
    assert.equal(v.done, true);
    assert.match(v.message, /Done\. 1 in a row/);
  });

  it("summarises the whole thing in one call", () => {
    logSession(db, { date: MON });
    const s = summary(db, MON);
    assert.equal(s.week, 1);
    assert.equal(s.totalWeeks, 12);
    assert.equal(s.sessions, 1);
    assert.ok(s.today.plan.movements.length === 4);
  });
});

describe("restarting the plan", () => {
  it("goes back to week 1 and starts on the given date", () => {
    for (const d of [MON, TUE, WED, THU]) logSession(db, { date: d, difficulty: "ok" });
    assert.equal(currentWeek(db), 2);
    const r = resetPlan(db, { startOn: "2026-08-24" });
    assert.equal(r.week, 1);
    assert.equal(r.startOn, "2026-08-24");
    assert.equal(r.previousSessions, 4);
    assert.equal(currentWeek(db), 1);
  });

  it("says it hasn't started yet, rather than showing today's workout", () => {
    resetPlan(db, { startOn: "2026-08-24" });
    const v = todayView(db, "2026-08-23");
    assert.equal(v.notStarted, true);
    assert.match(v.message, /Starts 2026-08-24/);
  });

  it("shows the workout once the start date arrives", () => {
    resetPlan(db, { startOn: "2026-08-24" });
    const v = todayView(db, "2026-08-24");
    assert.equal(v.notStarted, false);
    assert.equal(v.week, 1);
    assert.match(v.message, /should feel too easy/);
  });

  it("does not carry the old streak into the new run", () => {
    for (const d of [MON, TUE, WED, THU, FRI]) logSession(db, { date: d });
    assert.equal(streak(db, FRI), 5);
    resetPlan(db, { startOn: "2026-08-24" });
    assert.equal(streak(db, "2026-08-24"), 0, "a restart starts the streak at zero");
  });

  it("does not measure adherence against days before the restart", () => {
    for (const d of [MON, TUE, WED, THU, FRI]) logSession(db, { date: d });
    resetPlan(db, { startOn: "2026-08-24" });
    const a = adherence(db, 28, "2026-08-24");
    assert.equal(a.done, 0);
    assert.equal(a.weekdays, 1, "only the first day of the new run counts");
    assert.equal(a.pct, 0);
  });

  it("keeps the old sessions in the table — restart is not delete", () => {
    for (const d of [MON, TUE, WED]) logSession(db, { date: d });
    resetPlan(db, { startOn: "2026-08-24" });
    assert.equal(history(db).length, 3, "history is preserved");
    assert.equal(summary(db, "2026-08-24").sessions, 0, "but the new run counts from zero");
  });

  it("needs a fresh four weekdays to advance after a restart", () => {
    for (const d of [MON, TUE, WED, THU]) logSession(db, { date: d, difficulty: "ok" });
    resetPlan(db, { startOn: "2026-08-24" });
    logSession(db, { date: "2026-08-24", difficulty: "ok" });
    assert.equal(currentWeek(db), 1, "the old week's sessions must not count toward the new one");
  });
});

describe("steps: many readings per day, one total", () => {
  // The puller appends a new row every ~20 minutes with a climbing count, so a
  // day looks like 500, 1200, 3400, 6100... The day's TOTAL is the max, and the
  // baseline must be an average of daily totals, not of individual readings.
  it("takes the day's highest reading as that day's total", () => {
    for (let i = 0; i < 10; i++) {
      const d = new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10);
      for (const v of [400, 2100, 5200, 8000]) ingestWearable(db, d, { steps: v });
    }
    const s = stepTarget(db, "2026-08-10");
    assert.equal(s.baseline, 8000, "must be the daily total, not an average of intraday snapshots");
    assert.equal(s.target, 9000);
  });

  it("uses 28 DAYS, not the last 28 readings", () => {
    // 30 days at 3,000; the most recent 5 days at 9,000. Averaging the last 28
    // readings would land near 9,000 — averaging 28 days lands well below it.
    for (let i = 0; i < 30; i++) {
      const d = new Date(Date.UTC(2026, 6, 5 + i)).toISOString().slice(0, 10);
      for (const v of [1000, 2000, 3000]) ingestWearable(db, d, { steps: v });
    }
    for (let i = 0; i < 5; i++) {
      const d = new Date(Date.UTC(2026, 7, 4 + i)).toISOString().slice(0, 10);
      for (const v of [4000, 9000]) ingestWearable(db, d, { steps: v });
    }
    const s = stepTarget(db, "2026-08-08");
    assert.ok(s.baseline! > 3000 && s.baseline! < 6000, `baseline was ${s.baseline}, expected a 28-day blend`);
  });
});
