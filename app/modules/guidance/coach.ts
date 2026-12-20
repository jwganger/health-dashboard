// The coach (docs/GUIDANCE_SPEC.md §1, §6, §7).
//
// This is the module that answers the owner's actual complaint: "it just sits
// there and tells me what I have already told it." Three jobs:
//
//   react(db)     — what to say the moment something is logged
//   direction(db) — the morning brief: today's marching orders
//   drift(db)     — what's been going wrong for long enough to matter
//
// Design rules learned the hard way from the research:
//  - Never react to a single out-of-range value; a marginal result is noise
//    until it repeats.
//  - Say what to DO, not what happened. "You're at 6g fiber" is a fact;
//    "dinner needs to carry the fibre today" is guidance.
//  - Everything traceable back to a marker, so nothing sounds like an opinion.
import { type DB } from "../../shared/db.ts";
import * as cal from "../nutrition/calories.ts";
import * as labtargets from "../labtargets/index.ts";
import { weightStats } from "../goals/index.ts";
import { wearableLatest, stepsForDay } from "../wearable/index.ts";
import { coreLabs, labFlags, criticalValues, derived, askNext } from "./labs.ts";
import { LIBRARY, stars, withBuy, BUY, MY_STACK, stackCost, byId, type Intervention, type Buy } from "./evidence.ts";
import * as exp from "./experiments.ts";
import * as pantry from "../pantry/index.ts";
import * as ex from "../exercise/index.ts";
import { todayLocal, addDays } from "../../shared/dates.ts";

const today = () => todayLocal();
const r1 = (n: number) => Math.round(n * 10) / 10;

export type Tone = "good" | "neutral" | "warn" | "urgent";
export interface Line { tone: Tone; text: string; because?: string }

/* ------------------------------------------------------- adaptive targets -- */

export interface AdaptiveTarget {
  /** kcal/day the body is actually burning, measured from intake + weight change. */
  measuredBurn: number | null;
  goal: number;
  suggested: number | null;
  confidence: "none" | "low" | "good";
  explanation: string;
}

/**
 * Stop guessing the burn rate and measure it.
 *
 * Over any window: burn = average intake + (weight lost × 3500 / days). This is
 * the same idea MacroFactor uses, and it beats a formula because it's the real
 * number for this body, including whatever metabolic adaptation has occurred.
 *
 * Needs at least 14 days of both intake and weight to say anything, and says
 * so plainly when it can't.
 */
export function adaptiveTarget(db: DB, days = 28, asOf = today()): AdaptiveTarget {
  const goal = cal.getCalorieGoal(db);
  const w = weightStats(db);
  const start = new Date(new Date(asOf + "T00:00:00").getTime() - days * 86400000).toISOString().slice(0, 10);

  // Average intake over the window, counting only days that were actually logged.
  const rows = db.prepare(
    `SELECT e.occurred_at AS d, SUM(r.value) AS kcal
     FROM events e JOIN readings r ON r.event_id=e.id
     JOIN definitions df ON df.id=r.definition_id
     WHERE e.type='meal' AND df.key='calories' AND e.occurred_at>=? AND e.occurred_at<=?
     GROUP BY e.occurred_at`
  ).all(start, asOf) as Array<{ d: string; kcal: number }>;
  const loggedDays = rows.length;
  const avgIntake = loggedDays ? rows.reduce((a, r) => a + r.kcal, 0) / loggedDays : null;

  if (!avgIntake || loggedDays < 14 || w.perDay == null) {
    return {
      measuredBurn: null, goal, suggested: null,
      confidence: loggedDays >= 7 ? "low" : "none",
      explanation: loggedDays < 14
        ? `Needs about two weeks of consistent food logging before it can measure your burn rate — ${loggedDays} day${loggedDays === 1 ? "" : "s"} so far.`
        : "Needs a run of weigh-ins alongside the food log.",
    };
  }
  // perDay is lb lost per day (positive when losing). 3,500 kcal per lb.
  const measuredBurn = Math.round(avgIntake + w.perDay * 3500);
  // Target a ~1.5 lb/week loss, floored at 1,500 to protect lean mass.
  const suggested = Math.max(1500, Math.round((measuredBurn - 750) / 25) * 25);
  return {
    measuredBurn, goal, suggested, confidence: "good",
    explanation: `Over the last ${days} days you averaged ${Math.round(avgIntake)} cal/day and lost ${r1(w.perDay * 7)} lb/week, so you're burning about ${measuredBurn} cal/day. A target of ${suggested} keeps you losing roughly 1.5 lb a week.`,
  };
}

/* --------------------------------------------------------- the reaction ----- */

export interface Reaction { lines: Line[]; remaining: number | null; suggestions: string[] }

/**
 * Called the moment something is logged. This is item #1 on the owner's list:
 * the dashboard talks back instead of filing the entry away.
 */
export function react(db: DB, opts: { date?: string } = {}): Reaction {
  const date = opts.date ?? today();
  const day = cal.daySummary(db, date);
  // Fibre/sugar targets already come from the bloodwork-driven labtargets module,
  // so the coach doesn't invent its own — it reads the same numbers the Nutrition
  // page shows, and they stay in sync automatically.
  const lt = labtargets.labTargets(db, date);
  const flags = labFlags(db);
  const lines: Line[] = [];
  const remaining = day.target - day.total;

  if (day.meals.length === 0) {
    return { lines: [{ tone: "neutral", text: `Nothing logged yet today. Budget is ${day.target} calories.` }], remaining, suggestions: [] };
  }

  // 1. Where the day stands, phrased as what's left rather than what's gone.
  if (remaining > 0) {
    lines.push({ tone: "good", text: `That puts you at ${day.total}. You've got ${remaining} left today.` });
  } else {
    lines.push({ tone: "warn", text: `That puts you at ${day.total}, which is ${Math.abs(remaining)} over today's ${day.target}.`, because: "Your week's budget spreads the overage across the remaining days, so it isn't lost — just tighter." });
  }

  // 2. The two things that actually drive his flagged markers.
  const sugar = lt.targets.find(t => t.key === "sugar");
  const fiber = lt.targets.find(t => t.key === "fiber");
  if (sugar && !sugar.onTrack) {
    lines.push({
      tone: "warn", text: `You're at ${Math.round(sugar.today)}g of sugar against a ${sugar.target}g cap. Keep the rest of the day off it.`,
      because: "Cutting added sugar is the single best dietary lever on triglycerides — it works even when calories don't change.",
    });
  }
  if (fiber && !fiber.onTrack) {
    const short = Math.max(0, fiber.target - fiber.today);
    lines.push({
      tone: "neutral", text: `Fibre is at ${Math.round(fiber.today)}g of ${fiber.target}g — dinner needs to carry the other ${Math.round(short)}g.`,
      because: "Viscous fibre is worth up to half a point of A1c over three months.",
    });
  }
  void flags;

  // 3. What's in the house that fits (the pantry tie-in).
  const suggestions: string[] = [];
  try {
    const items = pantry.listItems(db, { tier: "counted" })
      .filter(i => i.on_hand > 0 && (i.category === "protein" || i.category === "produce"));
    for (const i of items.slice(0, 3)) suggestions.push(`${i.name} (${i.status})`);
    if (suggestions.length && remaining > 200) {
      lines.push({ tone: "good", text: `In the house that fits: ${suggestions.join(", ")}.` });
    }
  } catch { /* pantry not initialised yet */ }

  return { lines, remaining, suggestions };
}

/* --------------------------------------------------------- the direction --- */

export interface Direction { date: string; headline: string; lines: Line[]; focus: string | null }

/**
 * The morning brief. Not a mirror of yesterday — a plan for today, anchored to
 * whichever flagged marker currently deserves the attention.
 */
export function direction(db: DB, asOf = today()): Direction {
  const lines: Line[] = [];
  const w = weightStats(db);
  const adaptive = adaptiveTarget(db, 28, asOf);
  const flags = labFlags(db);
  const wear = wearableLatest(db);
  const L = coreLabs(db);

  // Sleep and weight first — the two things he can act on before breakfast.
  const sleepScore = (wear.metrics ?? []).find(m => m.key === "sleep_score");
  const sleepH = (wear.metrics ?? []).find(m => m.key === "sleep_hours");
  if (sleepH) {
    const h = sleepH.value;
    lines.push({
      tone: h >= 7 ? "good" : "warn",
      text: `Slept ${h}h${sleepScore ? `, score ${sleepScore.value}` : ""}.`,
      because: h < 7 ? "Short sleep drops insulin sensitivity about 20% the next day, which works directly against your A1c." : undefined,
    });
  }
  if (w.current != null) {
    const perWeek = w.perDay != null ? r1(w.perDay * 7) : null;
    lines.push({
      tone: "good",
      text: `Weight ${w.current}${perWeek ? `, trending down ${perWeek} lb/week` : ""}.`,
      because: w.lost != null && w.highest != null
        ? `You're down ${w.lost} lb from ${w.highest} — that's ${r1((w.lost / w.highest) * 100)}% of your starting weight.`
        : undefined,
    });
    // The milestone that actually matters clinically.
    if (w.lost != null && w.highest != null) {
      const pct = (w.lost / w.highest) * 100;
      if (pct >= 10) lines.push({
        tone: "good", text: `You're past 10% lost — the point where liver scarring starts reversing in the biopsy studies.`,
        because: "≥10% loss resolved fatty liver disease in 90% of people and reversed fibrosis in 45%.",
      });
    }
  }

  // Today's calorie target, from the measured burn rate rather than a guess.
  const target = adaptive.suggested ?? cal.getCalorieGoal(db);
  lines.push({
    tone: "neutral", text: `Today: ${target} calories.`,
    because: adaptive.confidence === "good" ? adaptive.explanation : undefined,
  });

  // Steps.
  const ySteps = stepsForDay(db, addDays(asOf, -1));
  const tSteps = stepsForDay(db, asOf);
  if (ySteps != null || tSteps != null) lines.push({
    tone: (ySteps ?? 0) >= 8000 ? "good" : "neutral",
    text: [ySteps != null ? `Steps yesterday: ${ySteps.toLocaleString()}.` : null,
           tSteps != null ? `Today so far: ${tSteps.toLocaleString()}.` : null].filter(Boolean).join(" "),
    because: (ySteps ?? 0) < 8000 ? "The liver-fat benefit of exercise needs about 150 minutes a week of moderate work to show up at all." : undefined,
  });

  // The routine. Deliberately stated as the small thing it is — the owner
  // dislikes exercise, so overselling it here is how adherence dies.
  try {
    const t = ex.todayView(db, asOf);
    if (t.rest) {
      lines.push({ tone: "neutral", text: "No routine today — weekend." });
    } else if (t.done) {
      lines.push({ tone: "good", text: `Routine done. ${t.streak} in a row.` });
    } else {
      lines.push({
        tone: "neutral",
        text: `Routine: week ${t.week}, about ${t.plan.minutes} minutes.`,
        because: t.week === 1 ? "It should feel too easy — that's the point of week one." : undefined,
      });
    }
  } catch { /* exercise not initialised */ }

  // The single marker to keep front of mind.
  let focus: string | null = null;
  if (flags.includes("trig_high")) focus = "triglycerides";
  else if (flags.includes("prediabetes")) focus = "hba1c";
  else if (flags.includes("alt_elevated")) focus = "alt";
  if (focus && L[focus]) {
    lines.push({
      tone: "neutral", text: `Focus: ${L[focus]!.name} at ${L[focus]!.value} ${L[focus]!.unit}.`,
      because: "Your raised triglycerides, A1c, CRP, liver enzymes and low testosterone are one problem showing up five ways — visceral fat driving insulin resistance. Weight loss moves all five.",
    });
  }

  const headline = w.current != null
    ? `${w.current} lb · ${target} cal today`
    : `${target} cal today`;
  return { date: asOf, headline, lines, focus };
}

/* ------------------------------------------------------------- the drift ---- */

export interface DriftItem { key: string; text: string; because: string; severity: Tone }

/**
 * Patterns over days, not single values. This is what lets the dashboard speak
 * first about something you wouldn't have noticed.
 */
export function drift(db: DB, asOf = today(), days = 7): DriftItem[] {
  const L = coreLabs(db);
  const out: DriftItem[] = [];
  const start = new Date(new Date(asOf + "T00:00:00").getTime() - days * 86400000).toISOString().slice(0, 10);

  const nutrient = (key: string) => db.prepare(
    `SELECT e.occurred_at AS d, SUM(r.value) AS v
     FROM events e JOIN readings r ON r.event_id=e.id JOIN definitions df ON df.id=r.definition_id
     WHERE e.type='meal' AND df.key=? AND e.occurred_at>=? AND e.occurred_at<=? GROUP BY e.occurred_at`
  ).all(key, start, asOf) as Array<{ d: string; v: number }>;

  // Targets come from the bloodwork-driven labtargets module, not hardcoded here.
  const lt = labtargets.labTargets(db, asOf);
  const fiberTarget = lt.targets.find(t => t.key === "fiber")?.target ?? 30;
  const sugarCap = lt.targets.find(t => t.key === "sugar")?.target ?? 50;

  const fiber = nutrient("fiber");
  if (fiber.length >= 4) {
    const missed = fiber.filter(x => x.v < fiberTarget).length;
    if (missed >= Math.ceil(fiber.length * 0.7)) out.push({
      key: "fiber", severity: "warn",
      text: `Fibre missed its ${fiberTarget}g target ${missed} of the last ${fiber.length} logged days.`,
      because: `Viscous fibre is worth up to half a point of A1c, and yours is ${L["hba1c"]?.value ?? "above target"}%.`,
    });
  }
  const sugar = nutrient("sugar");
  if (sugar.length >= 4) {
    const over = sugar.filter(x => x.v > sugarCap).length;
    if (over >= Math.ceil(sugar.length * 0.6)) out.push({
      key: "sugar", severity: "warn",
      text: `Sugar was over its ${sugarCap}g cap ${over} of the last ${sugar.length} logged days.`,
      because: `This is the lever with the most direct evidence against triglycerides at ${L["triglycerides"]?.value ?? "your level"} — it works independently of calories.`,
    });
  }

  // Weight plateau while eating on target — the thing that quietly kills motivation.
  const w = weightStats(db);
  if (w.perDay != null && Math.abs(w.perDay) < 0.02) out.push({
    key: "plateau", severity: "neutral",
    text: "Weight has been flat for a while.",
    because: "A smaller body burns less, so a target set months ago stops being a deficit. The adaptive target on this page recalculates it from what you're actually burning.",
  });

  // Steps.
  // Steps, measured against HIS baseline plus a thousand — never a generic 10k.
  // Judge a finished day (yesterday), not today's partial count.
  const ySteps = stepsForDay(db, addDays(asOf, -1));
  const st = ex.stepTarget(db, asOf);
  if (ySteps != null && st.target && ySteps < st.target) out.push({
    key: "steps", severity: "neutral",
    text: `${ySteps.toLocaleString()} steps yesterday, against your ${st.target.toLocaleString()} target.`,
    because: "That target is your own 4-week average plus a thousand — about ten minutes of walking, not a number off the internet.",
  });

  // Routine adherence — reported as a fact, never as a scolding. Only speaks up
  // once a real pattern exists, and only below half, so a couple of missed days
  // never generates a nag.
  try {
    const a = ex.adherence(db, 14, asOf);
    if (a.weekdays >= 8 && a.done > 0 && a.pct < 50) out.push({
      key: "routine", severity: "neutral",
      text: `The routine has happened ${a.done} of the last ${a.weekdays} weekdays.`,
      because: "If the current week feels like too much, drop back a week rather than dropping it — repeating a week is normal.",
    });
  } catch { /* exercise not initialised */ }

  // Experiments whose review date has arrived.
  for (const e of exp.due(db, asOf)) out.push({
    key: `review_${e.id}`, severity: "neutral",
    text: `${e.name} is due for review.`,
    because: `You started it on ${e.started_at} to move ${e.target_marker ?? "a marker"}. Time to see whether it did.`,
  });

  return out;
}

/* ------------------------------------------------ recommendations for him --- */

export interface Recommendation {
  intervention: Intervention;
  stars: number;
  /** null when nothing blocks it. */
  blocked: { severity: "avoid" | "caution"; why: string } | null;
  alreadyTried: boolean;
  relevance: string;
}

/**
 * The evidence library, filtered and annotated for THIS person's labs.
 *
 * Blocked items are NOT hidden — they're shown with the reason, because the
 * owner will hear about them elsewhere and needs to know why they're a bad idea
 * for him specifically rather than just not seeing them.
 */
export function recommendations(db: DB): Recommendation[] {
  const flags = labFlags(db);
  const L = coreLabs(db);
  const out: Recommendation[] = [];

  for (const iv of LIBRARY) {
    const relevantTargets = iv.targets.filter(t => {
      const lv = L[t];
      return lv && lv.flag !== "in_range";
    });
    const hit = iv.contraindications.find(c => flags.includes(c.when));
    // Drop supplements that target nothing currently wrong with him — but NEVER
    // drop something that's actively contraindicated. He'll hear about those
    // elsewhere and needs to see why they're a bad idea for him specifically.
    if (!relevantTargets.length && iv.targets.length > 0 && !hit) continue;

    const tried = exp.history(db, iv.id).length > 0;
    const names = relevantTargets.map(t => L[t]!.name).join(", ");
    out.push({
      intervention: withBuy(iv), stars: stars(iv),
      blocked: hit ? { severity: hit.severity, why: hit.why } : null,
      alreadyTried: tried,
      relevance: names ? `Targets your ${names}` : "General support",
    });
  }
  // Best evidence first; anything blocked sorts to the bottom regardless.
  return out.sort((a, b) => {
    if (!!a.blocked !== !!b.blocked) return a.blocked ? 1 : -1;
    return b.stars - a.stars;
  });
}

/* ----------------------------------------- "I heard this on a podcast" ------ */

export interface Evaluation {
  query: string;
  found: Recommendation[];
  verdict: string;
  unknown: boolean;
}

/**
 * Item #9. Paste in whatever a podcast claimed and get the real evidence for
 * YOUR numbers, plus whether it's a bad idea for your liver.
 */
export function evaluate(db: DB, query: string): Evaluation {
  const flags = labFlags(db);
  const L = coreLabs(db);
  const q = query.toLowerCase().trim();
  const words = q.split(/[^a-z0-9]+/).filter(w => w.length > 2);
  // Score matches so the thing actually NAMED wins over something that merely
  // mentions the same marker — "ashwagandha for testosterone" must return
  // ashwagandha, not every intervention that touches testosterone.
  const scored = LIBRARY.map(i => {
    const name = `${i.id} ${i.name}`.toLowerCase();
    const hay = `${name} ${i.note ?? ""}`.toLowerCase();
    let score = 0;
    if (name.includes(q)) score += 100;
    for (const w of words) {
      if (name.includes(w)) score += 40;
      else if (hay.includes(w)) score += 5;
    }
    return { i, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score || stars(b.i) - stars(a.i));
  const matches = scored.map(x => x.i);

  if (!matches.length) {
    return {
      query, found: [], unknown: true,
      verdict: `Not in the library. That means nobody has curated the evidence for it here — not that it's worthless and not that it works. Treat it as unknown, and be especially careful with anything you'd swallow, given your ALT of ${L["alt"]?.value ?? "high"}.`,
    };
  }

  const found: Recommendation[] = matches.map(iv => {
    const hit = iv.contraindications.find(c => flags.includes(c.when));
    const relevant = iv.targets.filter(t => L[t] && L[t]!.flag !== "in_range");
    return {
      intervention: withBuy(iv), stars: stars(iv),
      blocked: hit ? { severity: hit.severity, why: hit.why } : null,
      alreadyTried: exp.history(db, iv.id).length > 0,
      relevance: relevant.length
        ? `Relevant to your ${relevant.map(t => L[t]!.name).join(", ")}`
        : "Doesn't target anything currently flagged for you",
    };
  });

  const top = found[0];
  const iv = top.intervention;
  let verdict: string;
  if (top.blocked?.severity === "avoid") {
    verdict = `Avoid this one. ${top.blocked.why}`;
  } else if (iv.best.negative) {
    verdict = `Tested and failed. ${iv.best.effect} (${iv.best.cite}, ${iv.best.year}). That's negative evidence, not missing evidence — a meaningful difference.`;
  } else if (top.stars >= 4) {
    verdict = `Worth considering. ${top.stars} stars: ${iv.best.effect} (${iv.best.cite}, ${iv.best.year}). Dose used in trials: ${iv.dose}.`;
  } else if (iv.physicianOnly) {
    verdict = `This is a prescription decision, not a supplement one — your doctor's call. For what it's worth: ${iv.best.effect}.`;
  } else {
    verdict = `Weak. ${top.stars} star${top.stars === 1 ? "" : "s"}: ${iv.best.effect} (${iv.best.cite}, ${iv.best.year}).`;
  }
  if (top.alreadyTried) verdict += " You've tried this before — see the stopped log.";
  return { query, found, unknown: false, verdict };
}

/* ------------------------------------------------------------ the brief ----- */

export interface Brief {
  date: string;
  critical: ReturnType<typeof criticalValues>;
  direction: Direction;
  drift: DriftItem[];
  adaptive: AdaptiveTarget;
  derived: ReturnType<typeof derived>;
  askNext: ReturnType<typeof askNext>;
  activeExperiments: exp.Experiment[];
  dueExperiments: exp.Experiment[];
  topRecommendations: Recommendation[];
}

/** Everything the Coach page needs, in one call. */
export function brief(db: DB, asOf = today()): Brief {
  return {
    date: asOf,
    critical: criticalValues(db),
    direction: direction(db, asOf),
    drift: drift(db, asOf),
    adaptive: adaptiveTarget(db, 28, asOf),
    derived: derived(db),
    askNext: askNext(db),
    activeExperiments: exp.active(db),
    dueExperiments: exp.due(db, asOf),
    topRecommendations: recommendations(db).filter(r => !r.blocked).slice(0, 6),
  };
}

/* ------------------------------------------------------ the shopping list -- */

export interface StackItem { id: string; name: string; buy: Buy; blocked: string | null }
/**
 * The agreed supplement stack with what to buy and what it costs. Re-checked
 * against the current labs every time, so if something becomes unsafe for him
 * (say ALT climbs and a contraindication fires) it is flagged here, not just
 * silently kept on the list.
 */
export function myStack(db: DB, ids: string[] = MY_STACK) {
  const flags = labFlags(db);
  const items: StackItem[] = ids.filter(id => BUY[id]).map(id => {
    const iv = byId(id)!;
    const hit = iv.contraindications.find(c => flags.includes(c.when));
    return { id, name: iv.name, buy: BUY[id], blocked: hit ? hit.why : null };
  });
  return { items, ...stackCost(ids) };
}
