import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import {
  simulateKg, mifflinRMR, jacksonBodyFatPct, lbToKg, kgToLb,
  setProjSettings, project,
} from "../../app/modules/projection/index.ts";
import { initNutrition, logMeal } from "../../app/modules/nutrition/index.ts";
import { setWeight, setGoalWeight } from "../../app/modules/goals/index.ts";
import { bootstrap } from "../../app/backend/app.ts";

describe("projection model — Hall dynamic, validated vs NIH rule of thumb", () => {
  it("Mifflin-St Jeor + Jackson body-fat are correct", () => {
    assert.equal(Math.round(mifflinRMR(lbToKg(245), 177.8, 40, "male")), 2028);
    assert.ok(Math.abs(jacksonBodyFatPct(40.9, 40, "male") - 40.1) < 0.5);
  });

  it("a sustained 500 kcal/day deficit asymptotes near -50 lb with ~half by 12 months", () => {
    const cm = 177.8, age = 40, bw0 = lbToKg(245);
    const rmr0 = mifflinRMR(bw0, cm, age, "male");
    const e0 = rmr0 * 1.55, ei = e0 - 500;
    const f0 = jacksonBodyFatPct(bw0 / Math.pow(cm / 100, 2), age, "male") / 100 * bw0;
    const s = simulateKg(bw0, f0, rmr0, e0, ei, 1825);
    const lostAt = (d: number) => 245 - kgToLb(s[d]);
    const asym = lostAt(1825), yr1 = lostAt(365);
    assert.ok(asym > 45 && asym < 55, `asymptote ~50, got ${asym.toFixed(1)}`);            // 500/10 = 50 lb
    assert.ok(yr1 / asym > 0.45 && yr1 / asym < 0.60, `~half by 1yr, got ${(yr1 / asym * 100).toFixed(0)}%`);
    assert.ok(lostAt(7) > 0.6 && lostAt(7) < 1.1, `~1 lb/wk early, got ${lostAt(7).toFixed(2)}`);
    // curve must decelerate (not the flat 3500 rule)
    const month1 = kgToLb(s[0]) - kgToLb(s[30]), month12 = kgToLb(s[335]) - kgToLb(s[365]);
    assert.ok(month1 > month12, "loss decelerates over time");
  });

  it("eating at maintenance holds weight roughly flat", () => {
    const bw0 = lbToKg(200), rmr0 = mifflinRMR(bw0, 175, 35, "male"), e0 = rmr0 * 1.5;
    const s = simulateKg(bw0, 0.25 * bw0, rmr0, e0, e0, 365); // intake == expenditure
    assert.ok(Math.abs(kgToLb(s[365]) - 200) < 2, "stays within 2 lb of start");
  });
});

describe("projection — assembled from the dashboard's data", () => {
  let db: DB;
  beforeEach(() => { db = openDb(":memory:"); initNutrition(db); });

  it("is not ready until height/age and a few logged days exist", () => {
    assert.match(project(db, "2026-06-20").reason ?? "", /height/i);
    setProjSettings(db, { heightCm: 177.8, age: 40, sex: "male" });
    setWeight(db, 245, "2026-06-19");
    assert.match(project(db, "2026-06-20").reason ?? "", /food/i); // weight ok, but no intake yet
  });

  it("projects a losing trajectory with horizons and a goal date", () => {
    setProjSettings(db, { heightCm: 177.8, age: 40, sex: "male", activity: 1.55 });
    setWeight(db, 245, "2026-06-18"); setWeight(db, 244, "2026-06-19");
    setGoalWeight(db, 210);
    for (const d of ["2026-06-16", "2026-06-17", "2026-06-18", "2026-06-19", "2026-06-20"])
      logMeal(db, { date: d, name: "day", totals: { kcal: 2300, protein_g: 0 } });
    const p = project(db, "2026-06-20");
    assert.equal(p.ready, true);
    assert.equal(p.horizons.length, 7);
    assert.ok(p.dailyGapKcal! < 0, "running a deficit");
    assert.ok(p.horizons[0].weightLb < 245, "losing over the first month");
    assert.ok(p.horizons[6].weightLb < p.horizons[0].weightLb, "still trending down at 18 months");
    assert.ok(typeof p.goalDate === "string", "reaches the 210 goal within the cap");
  });
});

describe("milestone: getting out of the 200s", () => {
  it("projects a date for 199.9 that lands before the 170 lb goal", () => {
    const db = openDb(":memory:");
    bootstrap(db);
    setProjSettings(db, { heightCm: 172.7, age: 46, sex: "male", activity: 1.2 });
    setWeight(db, 232, "2026-08-01");
    setGoalWeight(db, 170);
    for (let i = 0; i < 20; i++) {
      const d = new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10);
      logMeal(db, { date: d, name: "day", totals: { kcal: 1400, protein_g: 150 } });
    }
    const p = project(db, "2026-08-23");
    assert.equal(p.ready, true, p.reason);
    const under200 = p.milestones.find(m => m.weightLb === 199.9)!;
    assert.ok(under200, "the 199.9 milestone should be present");
    assert.equal(under200.reached, false);
    assert.ok(under200.date, "should project a date at this deficit");
    assert.ok(under200.date! < (p.goalDate ?? "9999"), "199.9 must come before the 170 lb goal");
    assert.ok(under200.days! > 0);
  });

  it("says 'already there' rather than projecting a past date", () => {
    const db = openDb(":memory:");
    bootstrap(db);
    setProjSettings(db, { heightCm: 172.7, age: 46, sex: "male", activity: 1.2 });
    setWeight(db, 185, "2026-08-01");
    setGoalWeight(db, 170);
    for (let i = 0; i < 20; i++) {
      const d = new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10);
      logMeal(db, { date: d, name: "day", totals: { kcal: 1400, protein_g: 150 } });
    }
    const under200 = project(db, "2026-08-23").milestones.find(m => m.weightLb === 199.9)!;
    assert.equal(under200.reached, true);
    assert.equal(under200.date, null);
  });
});
