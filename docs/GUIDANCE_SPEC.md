# GUIDANCE_SPEC.md — turning the dashboard into a coach

Written 2026-08-08 after the owner's verdict on eighteen modules of dashboard:

> *"There is no feedback or real time information… I need it to make changes
> based on the information that is entered. I need it to guide me more. Right
> now, it just sits there and tells me what I have already told it."*

He was right. Every module built to that point followed the same pattern: you
tell it something, it stores it, it shows it back. Nothing ever *decided*
anything. This spec covers the eleven additions agreed one at a time, plus the
research behind them (`docs/RESEARCH_GUIDANCE.md`).

**Nothing here is a prescription.** Fibrosis staging, the testosterone workup,
and every prescription drug are the owner's physician's decisions.

---

## 0. The clinical frame that drives everything

The owner's flagged labs are **not five problems**. Triglycerides 236,
HbA1c 6.0%, hs-CRP 3.9, ALT 71 with an AST/ALT ratio of 0.41, and total
testosterone 198 are **one problem read five ways**: visceral-adiposity-driven
insulin resistance with fatty liver disease. LDL 64, total cholesterol 162,
glucose 92 and BP 122/78 are genuinely good and are **not targets**.

Two consequences the code enforces:

1. Interventions that hit the shared root (weight loss, exercise, alcohol,
   sugar) outrank interventions that nudge one number.
2. A raised ALT is a **hard safety constraint**, not a data point. Several popular
   supplements have documented hepatotoxicity, and one of them (ashwagandha)
   has fatal cases clustering in exactly this group.

---

## 1. Reaction engine — `coach.react()`

Runs the moment anything is logged. Returns what to say, not what happened.

- Where the day stands, phrased as **what's left**, not what's gone
- Fibre and sugar against the **bloodwork-driven targets** already computed by
  `modules/labtargets` — the coach does not invent its own numbers
- What's in the pantry that fits

Each line can carry a `because`, which always traces to a marker.

## 2. Evidence library — `evidence.ts`

Every recommendation comes from `LIBRARY`, carries a citation with a URL, and
gets a **computed** 1–5 star rating. Method follows InsideTracker's publicly
documented 7-factor approach (count, journal, recency, size, design, outcome
type, effect size).

Two rules that make this honest rather than decorative:

- **A trial marked `negative` is capped at 1 star** regardless of quality. A
  well-run trial showing no effect is strong evidence OF NO EFFECT and must
  never be presented as a strong recommendation. This is why HPS2-THRIVE
  (n=25,673) scores 1 star for niacin.
- **Industry funding costs 6 points.** Ashwagandha's supporting trial is
  manufacturer-funded, so its effect size is read as a ceiling.

## 3. Safety layer — `labs.ts` + contraindications

`labFlags()` reduces the panel to named states (`alt_elevated`, `prediabetes`,
`ldl_optimal`…). Each intervention declares contraindications against those
flags. Blocked items are **shown, not hidden** — with the reason — because he'll
hear about them elsewhere and needs to know why they're wrong *for him*.

Currently blocked when ALT is raised: ashwagandha, niacin, red yeast rice, green tea
extract (all `avoid`), curcumin (`caution`). Red yeast rice is blocked twice —
liver, and nothing to gain when LDL is already optimal.

### 3.1 Critical values

The one genuinely non-replicable thing paid services do is phone you when a
value is dangerous. `criticalValues()` is the substitute: conventional critical
limits that bypass **all** optimisation logic and say one thing — seek care now.
Queued at priority 1, exempt from the notification cap.

### 3.2 The multiple-comparisons discipline

A reference interval is the middle 95% of a reference population, so 1 in 20
healthy people falls outside any given one. `LabValue.repeated` marks a finding
that has now happened twice. **A single marginal value is noise until it
repeats**, and the UI says so rather than treating it as a finding.

## 4. Calculated markers — `derived()`

Free from labs already logged: TG/HDL ratio, non-HDL cholesterol, AST/ALT
(De Ritis), FIB-4 when platelets exist, HOMA-IR when fasting insulin exists.
Each states what it was computed from, so it can never look like a test that was
paid for.

`askNext()` maintains the running "ask for these next time" list, derived from
what's **missing** rather than what's abnormal. Platelets rank first: they're
the one missing ingredient for FIB-4.

## 5. Experiment loop — `experiments.ts`

Starting something creates an experiment with a dose, a target marker, a
baseline snapshot, and a **review date computed from the intervention's
documented time-to-effect**. At review, `judge()` re-reads the marker:

- No new blood work → **unclear**, never a guess from a trend line
- Change under 5% → **no effect** ("inside normal test-to-test variation")
- Real move the right way → **worked**, with an explicit note that other things
  changed too, so it isn't proof of causation
- Real move the wrong way → **worse**, stop and tell your doctor

Retest cadence is 8–12 weeks, matching the physiology, not the annual rhythm the
commercial services use for business reasons. The owner draws quarterly.

### 5.1 The stopped log

`stoppedLog()` keeps everything dropped, with the reason and the numbers.
Commercial products hide failures because failures don't sell subscriptions.
This system has no product to sell, so negative results are first-class output.

## 6. Optimal ranges and percentiles

`OPTIMAL` is **data with provenance** — every band names its source, and where
it's a judgment call it says "JUDGMENT CALL" rather than implying a citation
exists (see testosterone). Shown as a narrow band inside the lab's wide one.

`percentile()` places values against US men 45–64 from published NHANES summary
statistics. "Better than 96% of men your age" beats "in range", and it shows
progress while a value is still technically abnormal.

## 7. Adaptive targets — `adaptiveTarget()`

Stops guessing the burn rate and measures it:

```
burn = average intake + (weight change × 3500 / days)
```

Needs ≥14 days of both logs and says so plainly when it can't. Suggests a target
for ~1.5 lb/week, floored at 1,500 kcal to protect lean mass in a man in his 40s
with low testosterone.

## 8. Notifications — `notify.ts`

**Cap: 2 routine notifications per day, enforced in the queue, not left to the
sender's judgement.** Agreed explicitly with the owner. Low-priority items are
**dropped, not deferred** — a nudge about yesterday's fibre is worthless.
Critical values are priority 1 and exempt.

Delivery via ntfy (`NTFY_URL` in `config/.env`). With no URL configured,
notifications still queue and appear on the dashboard, and `deliver()` reports
that plainly instead of failing silently.

## 9. Live page — `/api/pulse`

A row-count version string polled every 30s. When it changes — the watch synced,
someone logged a meal, a notification arrived — the current view reloads.
Skipped while the tab is hidden; fires immediately on becoming visible.

## 10. "Heard something?" — `evaluate()`

Paste in a podcast claim. Matching is scored so the thing actually **named**
wins over anything that merely mentions the same marker. Returns the real
evidence grade, whether it's relevant to his flagged markers, whether it's
dangerous for his liver, and whether he's already tried it.

When it doesn't know, it says so — *"not that it's worthless and not that it
works"* — rather than implying either.

---

## 11. What's deliberately NOT here

- **Questionnaire- or SNP-driven personalisation.** A systematic review of RCTs
  found no consistent benefit. Personalise on measured deficiency only.
- **Panel maximalism.** More markers on an asymptomatic person guarantees more
  false positives.
- **Unfalsifiable composite scores.** Every number here can be checked against
  an external reference.
- **Anything that profits from a recommendation.** The system has no product to
  sell, which is its main epistemic advantage. "No intervention indicated" and
  "stop taking this" are first-class outputs.

## 12. Maintenance

The evidence library will go stale. When updating an entry, update `best` and
let `stars()` recompute — never hand-edit a rating. Add the source URL or don't
add the entry.

Unfinished from the research (`RESEARCH_GUIDANCE.md` §6): the survey of live
evidence APIs (LiverTox, NIH ODS, openFDA, DSLD, RxNorm). The current library is
curated static data, which is what every commercial product ships anyway.
