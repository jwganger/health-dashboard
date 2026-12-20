# RESEARCH_GUIDANCE.md — how everyone else turns health data into guidance

Research done 2026-08-08, before building anything, because the owner's verdict on
the dashboard was: *"it just sits there and tells me what I have already told it."*

This file records what the market actually does, what's worth stealing, what
isn't, and a ranked list of candidate builds. **Nothing here is decided.** Each
item is meant to be discussed one at a time.

Status: the product landscape is researched thoroughly. **Two threads are
unfinished** and must be completed before the items that depend on them are
built: (a) evidence/safety data sources — LiverTox, NIH ODS, openFDA, DSLD,
RxNorm, Examine licensing; (b) adaptive-coaching apps — MacroFactor, Whoop,
Levels, Zoe. Flagged again in §6.

---

## 1. Every product in this category is the same five stages

Strip the branding off InsideTracker, Function Health, Superpower, Thorne,
Marek, Viome and Blueprint and they are all this:

1. **Acquire** — order a panel through Quest/Labcorp on a telehealth standing order, or ingest a PDF you already have
2. **Normalize** — map messy lab names/units to a canonical biomarker vocabulary
3. **Range** — overlay a narrower "optimal" band on the lab's population reference interval
4. **Fire rules** — a marker outside its band triggers a pre-written recommendation from a curated library
5. **Retest** — re-draw, chart the delta, claim credit

The "AI" in almost all of them sits at the *presentation* layer, not the
decision layer. InsideTracker's own B2B description gives the game away:
*"a hybrid AI approach that combines deep learning pattern recognition with
explicit, rule-based logic."* It's a rules engine with a model on top.

**Consequence for us:** stages 2, 3 and 5 are where the value is, and all three
are replicable by one person on a Pi. Stage 4's "proprietary" content library is
the most replicable part of all.

---

## 2. Worth stealing, in priority order

### 2.1 InsideTracker's evidence star rating ⭐ the single best artifact found
The only company in the category that publishes **how** it grades evidence.
Every recommendation carries 1–5 stars computed from seven disclosed factors:

1. number of supporting studies
2. journal impact factor of the primary source
3. recency (post-2010 scores highest)
4. study sample size
5. study design (meta-analysis ranked highest)
6. outcome type (disease-risk outcomes beat biomarker-only outcomes)
7. effect size

Their worked example: "eat ≥1 serving of nuts/day to lower LDL" = 4 stars, three
meta-analyses, primary source AJCN, effect −4.8 mg/dL LDL.

Source: https://blog.insidetracker.com/star-rating-system

**Why it matters here:** it is exactly the answer to "how do I get correct
information from the dashboard." A Sinclair-podcast item would render as 1 star,
mouse-only, and sort to the bottom — automatically, without argument.

### 2.2 Superpower's recommendation contract
Every recommendation ships **actionable + time-bound + with a retest date**, and
their stated principle is *"detect patterns, not single flags."* That converts a
supplement list into a testable experiment: dose, the marker it should move, and
the date we check.

### 2.3 Marek's 8–12 week retest cadence
Not the annual/semiannual rhythm the DTC platforms use. Ferritin, 25-OH-D, B12,
homocysteine and hs-CRP all move in 8–12 weeks. **Annual retesting is a business
model artifact, not physiology.**

### 2.4 Bryan Johnson's discontinuation log ⭐ nobody sells this
He publicly logs what he *stopped* and why — plasma exchange (no benefit),
HGH (raised intracranial pressure), rapamycin (adverse lipids and glucose, after
~5 years). Every commercial product hides its failures because failures don't
sell subscriptions. **A personal system has no reason to hide them**, which makes
"stopped and why" potentially the highest-signal page in the whole dashboard.

### 2.5 Percentile framing instead of binary in-range/out-of-range
Blueprint targets age-percentile rank rather than a band. "Your ApoB is at the
12th percentile for your age" beats "in range." NHANES distributions are public
and free.

### 2.6 User-editable optimal ranges with provenance (HealthMatters)
Ranges should be **data, not code** — each with a note saying where it came from
(paper, guideline, or judgment). Then the thresholds can be revised without a
deploy, and we can look back years later and see which ones were right.

### 2.7 get-based — read this before writing a line
https://github.com/elkimek/get-based (AGPL-3.0, active, v1.7.7 May 2026)

The closest open-source thing to what we're describing. Already has: AI PDF
import mapping to 287+ biomarkers, optimal-range overlays, calculated markers
(HOMA-IR, TG/HDL, ApoB/ApoA-I, De Ritis, NLR), PhenoAge + Bortz biological age,
**supplement/medication timeline overlaid on biomarker charts** (i.e. the retest
loop, already built), custom knowledge source with citations, MCP agent access,
local-first storage, no build step.

Others: OpenHealth (3.9k stars, but it's chat-over-records — no ranges, no rules,
no loop), Mere Medical (actually connects to patient portals via SMART-on-FHIR),
Fasten OnPrem (**common misconception — the open-source version cannot import
from providers; that's the commercial Fasten Connect. Don't build on it**).

**Nobody has published an open rules engine mapping biomarker → intervention →
dose → evidence grade. That's the actual gap.**

---

## 3. Deliberately NOT stealing

- **Unfalsifiable proprietary scores (Viome).** Every published study supporting
  their health outcomes is company-authored and company-funded. Worse: users who
  retested at 6 months and got worse results were reportedly told there's no
  mechanism to compare two of their own tests. That's the exact failure we're
  building against.
- **Selling the thing you recommend (Thorne).** A supplement manufacturer running
  the test that recommends its supplements. **Our system has no product to sell,
  which is its main epistemic advantage** — so "no intervention indicated" and
  "stop taking this" must be first-class outputs.
- **Questionnaire- or SNP-driven supplement picking.** A systematic review of RCTs
  of personalized nutrition found no consistent benefit on dietary, behavioral or
  health outcomes (PMC9570623). Care/of shut down in 2024. Personalize on
  **measured deficiency only.**
- **Panel maximalism.** See below.

---

## 4. Two things that must be designed in from the start

### 4.1 The multiple-comparisons problem
A reference interval is the central 95% of a reference population — the 2.5th to
97.5th percentile. There is **no theory that people inside it are healthy**; ±2 SD
is pragmatism. By construction **1 in 20 healthy people falls outside any given
interval**, so a 100-marker panel should be *expected* to throw ~5 flags on a
perfectly healthy person.

This is the mathematical root of the Function Health overdiagnosis complaints,
and no amount of narrative fixes it. Practical rule for us: **a single marginally
out-of-range value is noise until it repeats.**

### 4.2 Critical-value escalation
The one genuinely non-replicable thing these companies do is have a duty of care —
someone phones you when a value is dangerous. We must hard-code that instead:
values like K+ <2.5 or >6.5, glucose >400, Hgb <7, platelets <50, calcium >13
bypass all "optimization" logic and say one thing: **seek care now.**

---

## 5. Ranked candidate builds

To be discussed one at a time. Ordered by how directly each answers *"it doesn't
guide me and it isn't live."*

| # | Candidate | Why it's here | Depends on |
|---|---|---|---|
| 1 | **Reaction engine** — runs on every write, so logging a meal or a weigh-in produces an immediate consequence ("that leaves 420 for dinner; here are 3 things in your freezer that fit") | This IS the complaint. Nothing else matters if the page stays passive | — |
| 2 | **Evidence-graded recommendation library** — every suggestion carries stars, dose, mechanism, citations, using InsideTracker's public 7-factor formula | Directly answers "how do I get correct information" | evidence-source research (unfinished) |
| 3 | **Safety layer** — contraindications keyed to *his* labs (a raised ALT rules things out), plus hard-coded critical-value escalation | A recommender that doesn't know about the liver is worse than none | LiverTox research (unfinished) |
| 4 | **Experiment loop** — every intervention gets a target marker, a dose, and a review date; at the next draw it returns a verdict: worked / didn't / unclear | Turns a supplement list into science. Steals Superpower's contract + Marek's cadence | #2 |
| 5 | **"Stopped and why" log** — first-class view of every intervention dropped, with the marker delta and the reason | Nobody sells this. Highest signal per line of code | #4 |
| 6 | **Calculated markers, free** — TG/HDL, non-HDL, De Ritis (AST/ALT), ApoB/ApoA-I, HOMA-IR. The Function v. Superpower lawsuit revealed these make up much of what's sold as "biomarkers" | Costs nothing; several computable from labs already logged | — |
| 7 | **Optimal ranges as editable data with provenance**, shown as a narrow band inside the wide grey lab range | Makes thresholds arguable and revisable instead of buried in code | — |
| 8 | **Percentile framing vs NHANES** — "your waist is at the Nth percentile for your age" | More motivating and more honest than in/out of range | — |
| 9 | **"Heard it somewhere" evaluator** — type in what a podcast claimed, get back the real evidence grade *for his markers*, plus whether it's a bad idea for his liver | Born from the Sinclair episode. Cheap once #2 and #3 exist | #2, #3 |
| 10 | **Live page + phone notifications** — the plumbing that lets the dashboard speak first instead of waiting to be opened | Without this, guidance only arrives when he goes looking for it | — |
| 11 | **Adaptive targets** — calories/macros recalculate from actual weight trend and Garmin activity rather than sitting at a fixed 1,800 | Previously skipped as low-value; the "make changes based on what's entered" complaint puts it back on the table | — |

---

## 6. Unfinished research — do before building #2, #3, #9, #11

- **Evidence & safety data sources.** LiverTox (NIH/NIDDK — critical when ALT is raised),
  NIH ODS fact sheets, openFDA/CAERS, DSLD, RxNorm/RxNav (verify: the drug
  interaction API was believed retired), DailyMed, Examine.com licensing, PubMed
  E-utilities, Semantic Scholar. Need: API availability, licensing for personal
  use, formats, rate limits.
- **Per-intervention evidence** for the markers that actually matter here:
  omega-3/EPA for triglycerides, berberine and inositol for A1c, soluble fiber,
  red yeast rice (liver risk), niacin, milk thistle, NAC, vitamin D, magnesium,
  creatine, curcumin, green tea extract, ashwagandha, zinc/boron. Several of
  these have **documented hepatotoxicity** and must be excluded when ALT is raised —
  that list needs to be sourced properly, not from memory.
- **Adaptive coaching mechanics.** MacroFactor's adaptive TDEE algorithm, Whoop
  and Oura daily readiness/advice, Levels/Signos CGM feedback loops, Zoe scoring.
  These are the state of the art for item #1 and #11.

---

## 7. What a self-hosted dashboard genuinely cannot do

Worth being honest about, so we don't pretend otherwise:

1. **Order labs** — most US states require a physician's order; that telehealth
   standing-order network is these companies' real asset
2. **Get their lab pricing** — $199–365 for 55–100 markers is contracted volume pricing
3. **Prescribe** — TRT, GLP-1s, metformin all need a prescriber
4. **Duty-of-care escalation** — replaced by hard-coded critical values (§4.2)
5. **Live cohort comparison** — but NHANES gets most of the way there
6. **Proprietary assays** — Viome's metatranscriptomics, Galleri, MRI

Everything else on the list above is replicable.

---

## 8. Sources

Products: [InsideTracker star ratings](https://blog.insidetracker.com/star-rating-system) ·
[InsideTracker optimized zones](https://support.insidetracker.com/en-US/how-does-insidetracker-determine-optimized-zones-288940) ·
[InsideTracker B2B pivot](https://longevity.technology/news/insidetracker-pivots-from-consumer-brand-to-ai-platform/) ·
[Function Health](https://www.functionhealth.com/how-it-works) ·
[Dr. Murphy — "Is More Always Better?"](https://doctormurphy.substack.com/p/is-more-always-better-a-longevity) ·
[Function v. Superpower analysis](https://www.afslaw.com/perspectives/longevity-lens/competing-biomarker-providers-clash-function-health-sues-superpower) ·
[Thorne personalization FAQ](https://www.thorne.com/faq/how-does-thorne-personalize-my-recommendations) ·
[Thorne scraps at-home kits](https://athletechnews.com/thorne-scraps-at-home-kits-plans-biomarker-testing/) ·
[Blueprint protocol](https://protocol.bryanjohnson.com/) ·
[ACSH critique of Blueprint](https://www.acsh.org/news/2025/02/10/longevity-or-marketing-dissecting-claims-blueprint-protocol-49290) ·
[Viome review (Innerbody)](https://www.innerbody.com/viome-review)

Method: [Personalized nutrition RCT systematic review](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9570623/) ·
[Reference intervals review](https://pmc.ncbi.nlm.nih.gov/articles/PMC4783089/) ·
[Limitations of the reference interval](https://www.frontierspartnerships.org/journals/british-journal-of-biomedical-science/articles/10.3389/bjbs.2024.12339/full)

Open source: [get-based](https://github.com/elkimek/get-based) ·
[OpenHealth](https://github.com/OpenHealthForAll/open-health) ·
[Mere Medical](https://meremedical.co/) ·
[Fasten OnPrem](https://github.com/fastenhealth/fasten-onprem) ·
[awesome-biomarkers](https://github.com/markwk/awesome-biomarkers) ·
[HealthMatters](https://healthmatters.io/plans/personal)
