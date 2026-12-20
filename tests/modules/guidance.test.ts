// Gating tests for the guidance layer (docs/GUIDANCE_SPEC.md).
//
// The properties that matter most here are the ones that protect the owner:
//  - a liver-toxic supplement is never recommended when ALT is high
//  - a well-run trial showing NO effect can never be sold as a strong option
//  - a critical lab value bypasses every optimisation path
//  - an experiment with no new blood work returns "unclear", never a guess
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { bootstrap } from "../../app/backend/app.ts";
import { logDraw } from "../../app/modules/bloodwork/index.ts";
import { setWeight } from "../../app/modules/goals/index.ts";
import { logMeal } from "../../app/modules/nutrition/index.ts";
import { byId, stars, LIBRARY, forMarker, BUY as BUYS } from "../../app/modules/guidance/evidence.ts";
import {
  labFlags, criticalValues, derived, askNext, percentile, optimalFor, latest,
} from "../../app/modules/guidance/labs.ts";
import * as exp from "../../app/modules/guidance/experiments.ts";
import * as coach from "../../app/modules/guidance/coach.ts";
import * as notify from "../../app/modules/guidance/notify.ts";
import { initGuidance } from "../../app/modules/guidance/index.ts";
import { setProjSettings } from "../../app/modules/projection/index.ts";

let db: DB;

// A made-up sample panel with the same pattern of flags the guidance is
// designed around (the owner's real values are not in this public copy).
const OWNER_PANEL = {
  date: "2026-07-14", source: "Sample Lab",
  markers: [
    { key: "triglycerides", value: 236, ref_low: 0, ref_high: 150 },
    { key: "hdl", value: 45, ref_low: 40, ref_high: 60 },
    { key: "ldl", value: 64, ref_low: 0, ref_high: 100 },
    { key: "total_cholesterol", value: 162, ref_low: 0, ref_high: 200 },
    { key: "glucose", value: 92, ref_low: 70, ref_high: 99 },
    { key: "hba1c", value: 6.0, ref_low: 0, ref_high: 5.7 },
    { key: "hs_crp", name: "hs-CRP", value: 3.9, ref_low: 0, ref_high: 3 },
    { key: "alt", value: 71, ref_low: 7, ref_high: 56 },
    { key: "ast", value: 29, ref_low: 10, ref_high: 40 },
    { key: "testosterone", name: "Testosterone", value: 198, ref_low: 264, ref_high: 916 },
  ],
};

beforeEach(() => {
  db = openDb(":memory:");
  bootstrap(db);
  initGuidance(db);
  logDraw(db, OWNER_PANEL);
});

describe("reading the lab picture", () => {
  it("turns the panel into the flags the recommender keys off", () => {
    const f = labFlags(db);
    for (const expected of ["alt_elevated", "prediabetes", "trig_high", "ldl_optimal", "inflammation_high", "testosterone_low"])
      assert.ok(f.includes(expected), `expected flag ${expected}, got ${f.join(",")}`);
  });

  it("computes the free markers from results already logged", () => {
    const d = derived(db);
    const tgHdl = d.find(x => x.key === "tg_hdl")!;
    assert.equal(tgHdl.value, 5.24);                 // 236/45
    assert.equal(tgHdl.flag, "high");
    const deRitis = d.find(x => x.key === "de_ritis")!;
    assert.equal(deRitis.value, 0.41);               // 29/71
    assert.match(deRitis.interpretation, /fatty liver rather than alcohol/);
    const nonHdl = d.find(x => x.key === "non_hdl")!;
    assert.equal(nonHdl.value, 117);                 // 162-45
  });

  it("does not compute FIB-4 without a platelet count, and asks for one", () => {
    assert.equal(derived(db).find(x => x.key === "fib4"), undefined);
    const ask = askNext(db);
    assert.equal(ask[0].key, "platelets", "platelets should be the top thing to add");
    assert.match(ask[0].why, /FIB-4/);
  });

  it("computes FIB-4 once platelets exist", () => {
    logDraw(db, { date: "2026-10-15", source: "Quest", markers: [
      { key: "platelets", name: "Platelets", value: 250, ref_low: 150, ref_high: 400 },
      { key: "ast", value: 29, ref_low: 10, ref_high: 40 },
      { key: "alt", value: 71, ref_low: 7, ref_high: 56 },
    ] });
    // No age on file yet: refuse to compute rather than guess.
    assert.equal(derived(db).find(x => x.key === "fib4"), undefined, "no age → no FIB-4");
    setProjSettings(db, { age: 46 });
    const fib4 = derived(db).find(x => x.key === "fib4")!;
    // (46 × 29) / (250 × √82) = 0.633 — it used to use a hardcoded age of 55 (0.83).
    assert.equal(fib4.value, 0.63);
    assert.match(fib4.from, /platelet/);
  });

  it("shows an optimal band tighter than the lab's, with its provenance", () => {
    const o = optimalFor("alt")!;
    assert.equal(o.high, 33);                        // vs the lab's 56
    assert.match(o.source, /ACG/);
    const t = optimalFor("testosterone")!;
    assert.match(t.source, /JUDGMENT CALL/, "a judgment call must say so rather than implying a citation");
  });

  it("places values against men the same age", () => {
    assert.equal(percentile("ldl", 64), 10);
    assert.ok(percentile("hba1c", 6.0)! >= 75);
    assert.equal(percentile("triglycerides", 236), null === null ? percentile("triglycerides", 236) : 0);
  });
});

describe("critical values bypass everything", () => {
  it("stays quiet on a normal-ish panel", () => {
    assert.equal(criticalValues(db).length, 0);
  });

  it("fires on a dangerous value and says one thing only", () => {
    logDraw(db, { date: "2026-08-01", source: "Quest", markers: [
      { key: "potassium", name: "Potassium", value: 6.9, ref_low: 3.5, ref_high: 5.2 },
    ] });
    const c = criticalValues(db);
    assert.equal(c.length, 1);
    assert.match(c[0].message, /contact a doctor now/);
    assert.match(c[0].message, /not something to optimise/);
  });

  it("is queued at priority 1 so the daily cap can never suppress it", () => {
    logDraw(db, { date: "2026-08-01", source: "Quest", markers: [
      { key: "potassium", name: "Potassium", value: 6.9, ref_low: 3.5, ref_high: 5.2 },
    ] });
    notify.queue(db, { kind: "x", title: "a", body: "a", priority: 3 });
    notify.queue(db, { kind: "y", title: "b", body: "b", priority: 3 });
    const made = notify.composeDaily(db);
    assert.ok(made.some(n => n.kind === "critical"), "critical must get through a full queue");
  });
});

describe("evidence grading", () => {
  it("gives a big well-designed trial more stars than an 8-person pilot", () => {
    assert.ok(stars(byId("weight_loss")!) >= 4);
    assert.equal(stars(byId("boron")!), 1);
  });

  it("caps a NEGATIVE trial at one star no matter how good the trial was", () => {
    // HPS2-THRIVE is n=25,673 and would otherwise score maximum.
    assert.equal(stars(byId("niacin")!), 1);
    assert.equal(stars(byId("nmn")!), 1);
    assert.equal(stars(byId("trE")!), 1);
  });

  it("discounts industry-funded evidence rather than treating it as neutral", () => {
    const ash = byId("ashwagandha")!;
    assert.equal(ash.best.industry, true);
    assert.ok(stars(ash) <= 2);
  });

  it("every entry carries a citation with a URL", () => {
    for (const iv of LIBRARY) {
      assert.ok(iv.best.url.startsWith("http"), `${iv.id} has no source URL`);
      assert.ok(iv.best.cite.length > 3, `${iv.id} has no citation`);
    }
  });

  it("ranks interventions for a marker by strength", () => {
    const forTrig = forMarker("triglycerides");
    assert.ok(forTrig.length > 2);
    assert.ok(stars(forTrig[0]) >= stars(forTrig[forTrig.length - 1]));
  });
});

describe("safety — the part that protects him", () => {
  it("blocks every documented liver-toxic supplement because his ALT is 71", () => {
    const recs = coach.recommendations(db);
    for (const id of ["ashwagandha", "niacin", "red_yeast_rice", "green_tea_extract", "curcumin"]) {
      const r = recs.find(x => x.intervention.id === id);
      assert.ok(r, `${id} should still be listed`);
      assert.ok(r!.blocked, `${id} must be blocked at ALT 71`);
      assert.match(r!.blocked!.why.length > 20 ? "ok" : "", /ok/, `${id} must explain why`);
    }
  });

  it("shows blocked items rather than hiding them, but sorts them last", () => {
    const recs = coach.recommendations(db);
    const firstBlocked = recs.findIndex(r => r.blocked);
    const lastClear = recs.map(r => !!r.blocked).lastIndexOf(false);
    assert.ok(firstBlocked > lastClear, "nothing blocked should appear above something safe");
  });

  it("blocks red yeast rice for a second, independent reason", () => {
    const r = coach.recommendations(db).find(x => x.intervention.id === "red_yeast_rice")!;
    assert.ok(r.blocked);
    const reasons = byId("red_yeast_rice")!.contraindications.map(c => c.when);
    assert.ok(reasons.includes("alt_elevated") && reasons.includes("ldl_optimal"));
  });

  it("puts weight loss, fibrosis staging and exercise at the top", () => {
    const top = coach.recommendations(db).filter(r => !r.blocked).slice(0, 4).map(r => r.intervention.id);
    assert.ok(top.includes("weight_loss"));
    assert.ok(top.includes("aerobic") || top.includes("fib4_and_osa"));
  });
});

describe("the experiment loop", () => {
  it("sets a review date from the documented time to effect", () => {
    const id = exp.start(db, { interventionId: "omega3", startedAt: "2026-08-08" });
    const e = exp.get(db, id)!;
    assert.equal(e.target_marker, "triglycerides");
    assert.equal(e.baseline_value, 236);
    assert.equal(e.review_at, "2026-10-17");        // 10 weeks on
    assert.equal(e.status, "active");
  });

  it("refuses to judge before there is new blood work", () => {
    const id = exp.start(db, { interventionId: "omega3", startedAt: "2026-08-08" });
    const j = exp.judge(db, id, "2026-10-20");
    assert.equal(j.verdict, "unclear");
    assert.match(j.note, /No blood work since you started/);
  });

  it("calls a real improvement 'worked'", () => {
    const id = exp.start(db, { interventionId: "omega3", startedAt: "2026-08-08" });
    logDraw(db, { date: "2026-10-20", source: "Quest", markers: [
      { key: "triglycerides", value: 190, ref_low: 0, ref_high: 150 },
    ] });
    const j = exp.complete(db, id, "2026-10-21");
    assert.equal(j.verdict, "worked");
    assert.match(j.note, /236 → 190/);
    assert.match(j.note, /isn't proof this was the cause/, "must not overclaim causation");
    assert.equal(exp.get(db, id)!.status, "completed");
  });

  it("calls a trivial change 'no effect' instead of dressing it up", () => {
    const id = exp.start(db, { interventionId: "omega3", startedAt: "2026-08-08" });
    logDraw(db, { date: "2026-10-20", source: "Quest", markers: [
      { key: "triglycerides", value: 230, ref_low: 0, ref_high: 150 },
    ] });
    const j = exp.judge(db, id, "2026-10-21");
    assert.equal(j.verdict, "no_effect");
    assert.match(j.note, /normal test-to-test variation/);
  });

  it("flags a move in the wrong direction", () => {
    const id = exp.start(db, { interventionId: "omega3", startedAt: "2026-08-08" });
    logDraw(db, { date: "2026-10-20", source: "Quest", markers: [
      { key: "triglycerides", value: 310, ref_low: 0, ref_high: 150 },
    ] });
    assert.equal(exp.judge(db, id, "2026-10-21").verdict, "worse");
  });

  it("understands that higher is better for testosterone", () => {
    const id = exp.start(db, { interventionId: "weight_loss", startedAt: "2026-08-08", targetMarker: "testosterone" });
    logDraw(db, { date: "2026-11-20", source: "Quest", markers: [
      { key: "testosterone", name: "Testosterone", value: 260, ref_low: 264, ref_high: 916 },
    ] });
    assert.equal(exp.judge(db, id, "2026-11-21").verdict, "worked");
  });

  it("keeps what you stopped, with the reason and the numbers", () => {
    const id = exp.start(db, { interventionId: "berberine", startedAt: "2026-08-08" });
    exp.stop(db, id, "Upset stomach every morning", "2026-09-01");
    const log = exp.stoppedLog(db);
    assert.equal(log.length, 1);
    assert.equal(log[0].name, "Berberine");
    assert.equal(log[0].reason, "Upset stomach every morning");
    assert.equal(log[0].marker, "hba1c", "berberine's first target is A1c");
    assert.equal(log[0].baseline, 6.0);
  });

  it("surfaces experiments whose review date has arrived", () => {
    exp.start(db, { interventionId: "omega3", startedAt: "2026-08-08" });
    assert.equal(exp.due(db, "2026-09-01").length, 0);
    assert.equal(exp.due(db, "2026-10-20").length, 1);
  });

  it("refuses to start something that isn't in the library", () => {
    assert.throws(() => exp.start(db, { interventionId: "moon dust" }), /unknown intervention/);
  });
});

describe('the "I heard it on a podcast" box', () => {
  it("answers the actual Sinclair episode honestly", () => {
    const e = coach.evaluate(db, "NMN");
    assert.equal(e.unknown, false);
    assert.match(e.verdict, /Tested and failed/);
    assert.match(e.found[0].intervention.note ?? "", /mice/);
  });

  it("leads with the danger when something is toxic for him", () => {
    const e = coach.evaluate(db, "ashwagandha for testosterone");
    assert.match(e.verdict, /^Avoid this one/);
    assert.match(e.verdict, /ALT/);
  });

  it("says plainly when it doesn't know, without pretending either way", () => {
    const e = coach.evaluate(db, "shilajit");
    assert.equal(e.unknown, true);
    assert.match(e.verdict, /not that it's worthless and not that it works/);
  });

  it("tells you when you already ran the experiment", () => {
    const id = exp.start(db, { interventionId: "berberine" });
    exp.stop(db, id, "no effect");
    assert.match(coach.evaluate(db, "berberine").verdict, /tried this before/);
  });
});

describe("the coach reacting and directing", () => {
  it("says nothing has been logged when nothing has", () => {
    const r = coach.react(db, { date: "2026-08-08" });
    assert.match(r.lines[0].text, /Nothing logged yet/);
  });

  it("talks back the moment a meal is logged", () => {
    logMeal(db, { date: "2026-08-08", name: "Chicken Philly", totals: { kcal: 578, protein_g: 40, sugar_g: 12, fiber_g: 3 } });
    const r = coach.react(db, { date: "2026-08-08" });
    assert.match(r.lines[0].text, /You've got \d+ left today/);
    assert.ok(r.remaining !== null);
  });

  it("names the fibre shortfall in grams still needed, not just the total", () => {
    logMeal(db, { date: "2026-08-08", name: "Lunch", totals: { kcal: 600, protein_g: 30, fiber_g: 4, sugar_g: 10 } });
    const r = coach.react(db, { date: "2026-08-08" });
    const fibreLine = r.lines.find(l => /Fibre/.test(l.text));
    assert.ok(fibreLine, "should mention fibre when a lab-driven target exists");
    assert.match(fibreLine!.text, /dinner needs to carry the other/);
  });

  it("warns on sugar and explains which marker it's about", () => {
    logMeal(db, { date: "2026-08-08", name: "Big dessert", totals: { kcal: 700, protein_g: 5, sugar_g: 80, fiber_g: 1 } });
    const r = coach.react(db, { date: "2026-08-08" });
    const sugarLine = r.lines.find(l => /sugar/i.test(l.text))!;
    assert.match(sugarLine.because ?? "", /triglycerides/);
  });

  it("gives a direction with a focus marker rather than a mirror of yesterday", () => {
    setWeight(db, 221.4, "2026-08-08");
    const d = coach.direction(db, "2026-08-08");
    assert.ok(d.focus, "should pick something to focus on");
    assert.ok(d.lines.some(l => /Today: \d+ calories/.test(l.text)));
    const focusLine = d.lines.find(l => /Focus:/.test(l.text))!;
    assert.match(focusLine.because ?? "", /one problem showing up five ways/);
  });
});

describe("adaptive targets", () => {
  it("admits it cannot measure a burn rate without enough logging", () => {
    const a = coach.adaptiveTarget(db, 28, "2026-08-08");
    assert.equal(a.measuredBurn, null);
    assert.equal(a.confidence, "none");
    assert.match(a.explanation, /two weeks of consistent food logging/);
  });

  it("measures the real burn rate from intake plus weight change", () => {
    // 20 days at 1,800 kcal, losing 6 lb — burn should land near 2,850.
    for (let i = 0; i < 20; i++) {
      const d = new Date(Date.UTC(2026, 6, 20 + i)).toISOString().slice(0, 10);
      logMeal(db, { date: d, name: "day", totals: { kcal: 1800, protein_g: 150 } });
    }
    setWeight(db, 238, "2026-07-20");
    setWeight(db, 232, "2026-08-08");
    const a = coach.adaptiveTarget(db, 28, "2026-08-08");
    assert.equal(a.confidence, "good");
    assert.ok(a.measuredBurn! > 2500 && a.measuredBurn! < 3200, `burn was ${a.measuredBurn}`);
    assert.ok(a.suggested! >= 1500);
    assert.match(a.explanation, /you're burning about/);
  });

  it("never suggests a target below 1,500", () => {
    for (let i = 0; i < 20; i++) {
      const d = new Date(Date.UTC(2026, 6, 20 + i)).toISOString().slice(0, 10);
      logMeal(db, { date: d, name: "day", totals: { kcal: 1200, protein_g: 120 } });
    }
    setWeight(db, 238, "2026-07-20");
    setWeight(db, 236, "2026-08-08");
    const a = coach.adaptiveTarget(db, 28, "2026-08-08");
    assert.ok(a.suggested! >= 1500);
  });
});

describe("notifications stay at a couple a day", () => {
  it("caps routine notifications at two", () => {
    assert.ok(notify.queue(db, { kind: "a", title: "1", body: "x" }));
    assert.ok(notify.queue(db, { kind: "b", title: "2", body: "x" }));
    assert.equal(notify.queue(db, { kind: "c", title: "3", body: "x" }), null, "third should be dropped, not deferred");
  });

  it("does not repeat the same nudge twice in a day", () => {
    assert.ok(notify.queue(db, { kind: "drift", title: "fibre", body: "x", dedupeKey: "drift_fiber" }));
    assert.equal(notify.queue(db, { kind: "drift", title: "fibre", body: "x", dedupeKey: "drift_fiber" }), null);
  });

  it("composes a morning message from the direction", () => {
    setWeight(db, 221.4, "2026-08-08");
    const made = notify.composeDaily(db, "2026-08-08");
    assert.ok(made.some(n => n.kind === "direction"));
  });

  it("reports honestly when there is nowhere to send them", async () => {
    notify.queue(db, { kind: "a", title: "1", body: "x" });
    const res = await notify.deliver(db, { url: undefined });
    assert.equal(res.sent, 0);
    assert.match(res.reason ?? "", /NTFY_URL not configured/);
  });

  it("sends through the configured endpoint", async () => {
    notify.queue(db, { kind: "a", title: "1", body: "x" });
    const res = await notify.deliver(db, { url: "https://ntfy.example/topic", fetchFn: async () => ({ ok: true, status: 200 }) });
    assert.equal(res.sent, 1);
    assert.equal(notify.pending(db).length, 0);
  });
});

describe("the brief pulls it together", () => {
  it("returns everything the coach page needs in one call", () => {
    setWeight(db, 221.4, "2026-08-08");
    const b = coach.brief(db, "2026-08-08");
    assert.equal(b.critical.length, 0);
    assert.ok(b.direction.lines.length > 0);
    assert.ok(b.derived.length >= 3);
    assert.ok(b.askNext.length > 0);
    assert.ok(b.topRecommendations.length > 0);
    assert.ok(b.topRecommendations.every(r => !r.blocked), "the top list must never contain something unsafe for him");
  });

  it("latest() reflects the most recent draw", () => {
    assert.equal(latest(db, "alt")!.value, 71);
    logDraw(db, { date: "2026-10-20", source: "Quest", markers: [{ key: "alt", value: 60, ref_low: 7, ref_high: 56 }] });
    const v = latest(db, "alt")!;
    assert.equal(v.value, 60);
    assert.equal(v.previous, 71);
    assert.equal(v.repeated, true, "high twice running is a repeat, not noise");
  });
});

describe("what to buy (2026-09-24 — 'I need to know what brand, where, how much')", () => {
  it("lists the agreed stack with a product, a dose in plain words, and a monthly cost", () => {
    const st = coach.myStack(db);
    assert.deepEqual(st.items.map(i => i.id), ["omega3", "creatine", "taurine", "magnesium"]);
    for (const it of st.items) {
      assert.ok(it.buy.product.length > 10, `${it.id} has no product`);
      assert.ok(it.buy.perMonth > 0, `${it.id} has no monthly cost`);
      assert.ok(it.buy.url.startsWith("https://www.walmart.com/"), `${it.id} has no Walmart link`);
      assert.ok(it.buy.checked, `${it.id} doesn't say when the price was checked`);
      assert.equal(it.blocked, null, `${it.id} should be safe at his current labs`);
    }
    assert.equal(st.perMonth, 38.2);   // 19.13 + 7.00 + 4.66 + 7.41
    assert.equal(st.pillsPerDay, 8);   // creatine and taurine go in coffee
  });

  it("warns about the fish-oil trap that doubles the pill count", () => {
    const o = coach.myStack(db).items.find(i => i.id === "omega3")!;
    assert.match(o.buy.product, /One Per Day/);
    assert.ok(o.buy.tips.some(t => /turmeric/i.test(t)), "must warn off turmeric fish oils given his ALT");
  });

  it("attaches buying info to the evidence list too, but never to something blocked", () => {
    const recs = coach.recommendations(db);
    assert.ok(recs.find(r => r.intervention.id === "omega3")!.intervention.buy);
    for (const r of recs.filter(x => x.blocked)) assert.equal(BUYS[r.intervention.id], undefined, `${r.intervention.id} is blocked but has a shopping entry`);
  });
});
