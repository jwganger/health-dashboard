# IDEAS_BACKLOG.md — possible features to add

Sourced from a 4-track review of consumer health apps, self-hosted projects,
nutrition apps, and labs/meds apps (2026-06-20). We work these **one at a time**:
discuss → decide → build → verify → check off. `[ ]` = not started,
`[~]` = discussed/decided, `[x]` = built.

## Top picks (high consensus, best value-for-effort)
1. [x] Weight-trend smoothing line — EWMA (α=0.1) line over raw weigh-ins on Trends; raw stats unchanged. (built 2026-06-20)
2. [x] Body-composition tracking (fat/muscle/water/bone/BMI) — auto-pulled from Index S2 via Garmin; shows on private Weight & body page + fat/muscle charts on Trends. (built 2026-06-20)
3. [x] Lab biomarker trends — tap a marker for its history chart (green reference band, dots by flag); "↓N since last" delta inline. (built 2026-06-20)
4. [x] Blood pressure log — dashboard card + page; sys/dia/pulse, AM/PM auto-tag, 7-day average, AHA category colors, sys/dia trend, delete. (built 2026-06-20)
5. [x] "Today" summary card (top of dashboard) — sleep, resting HR, Body Battery, steps, calories left, 7-day BP, smoke-free days + up to 3 rule-based insight lines. Weight excluded (private). (built 2026-06-20)
6. [ ] Adaptive calorie target (TDEE from weight+intake) + weekly check-in. [Med] — SKIPPED for now (2026-06-20)
7. [ ] Behavior ↔ outcome correlations (tag alcohol/late meals/etc.). [Med] — SKIPPED for now (2026-06-20)
8. [ ] Doctor-visit summary PDF (meds + labs + vitals + what changed). [Med] — SKIPPED for now (2026-06-20)

## Weight & body
- [ ] Optimal-vs-standard range bands ("in range but not optimal").
- [ ] Waist / body measurements logging.
- [ ] Protein target set per bodyweight (g per lb).

## Nutrition & food logging
- [ ] Recipe import from a URL.
- [ ] Barcode scan via Open Food Facts. — SKIPPED for now (needs Tailscale HTTPS for camera) (2026-06-20)
- [ ] "Copy yesterday" / most-logged quick entry.
- [ ] Natural-language logging ("2 eggs, toast, coffee").
- [ ] Micronutrient / fiber tracking tied to labs.
- [ ] Water / hydration tracking.
- [ ] Calorie-density traffic-light food flags.
- [ ] Fasting-window timer.

## Bloodwork & labs
- [ ] Lab PDF/photo import via OCR. [Hard — privacy tradeoff]
- [ ] Biomarker grouping by system (cardiac/metabolic/etc.).
- [ ] Per-result notes / annotations.
- [ ] Blood glucose logging.

## Meds, supplements & symptoms
- [ ] Dose reminders + adherence streak + refill/low-stock alerts.
- [ ] Symptom / mood / energy daily journal.
- [ ] "Experiments" — test whether a supplement moved a marker.
- [ ] Vaccination / procedure history.

## Wearable & recovery
- [ ] Composite readiness/recovery score from existing Garmin data.
- [ ] Resting-HR baseline + anomaly flag.
- [ ] HRV trend (if Garmin exposes it).
- [ ] Sleep-regularity score.
- [ ] Active-minutes vs 150/week goal.

## Weight projection (extra, requested)
- [x] Projection section on the private Weight & body page — projects weight at 1/2/3/6/9/12/18 months + a custom editable date + projected goal-weight date, from the average daily calorie balance since the dashboard started. Uses the Hall / NIH Body Weight Planner dynamic model (validated vs the rule of thumb), not the flat 3,500 rule. Garmin burn as TDEE with Mifflin-St Jeor fallback. Collects height/age/sex (private). (built 2026-06-20)

## Smoke-free (extra, requested)
- [x] Smoke-free page + dashboard card — days, money saved, cigarettes not smoked, health-recovery timeline; editable habit details; quit date stays in sync with the Today-card milestone. (built 2026-06-20)

## Whole-dashboard / cross-cutting
- [ ] Generalized streaks + calendar heatmap (extend quit-smoking milestone).
- [ ] Weekly digest (email).
- [ ] Year-in-review recap.
- [ ] One-click data export (CSV/JSON, or FHIR for doctors).

## Power-user / optional
- [ ] Home Assistant / MQTT publishing.
- [ ] Grafana / InfluxDB for deep dives.
- [ ] iCal meal-plan feed.

## Considered, recommend deferring
- [ ] AI photo food logging — needs cloud or heavy compute (breaks privacy-first).
- [ ] Live patient-portal / FHIR sync — fragile per-provider OAuth, cloud-leaning.

## Prerequisite noted
- A notification channel (email / Telegram / ntfy over Tailscale) is needed before
  any reminders or the weekly digest. Stand up once, reuse everywhere.
