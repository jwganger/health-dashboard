# module: meds-supplements

**Spec:** BUILD_SPEC §6.1–6.2. **Build slice:** §8.4 #8. **Status:** stub (not built).

**Meds & supplements (§6.1):** capture name, dose, start date, optional end date.
Active vs. stopped status — stopped items keep the historical record (visible
against past labs) but drop off the current list. **Never hard-delete.** Adding
more is just new entries, no rebuild. Supplements feed the planner (don't push
foods for something already supplemented).

**Supplement suggestion feature (§6.2) — most sensitive feature, framing visible:**
- Triggered by labs. Anchored on **NIH Office of Dietary Supplements** fact sheets
  (DSLD available for structured data). All public/free.
- **Allowed:** exact compound + form (D3 not D2; magnesium glycinate not oxide),
  NIH typical dose range, quality markers (third-party tested, USP-verified).
- **NOT allowed:** an exact personal dose, or a specific brand to buy.
- Every suggestion carries its **source + "confirm with your doctor"** framing —
  keep it visible, not buried.
- Loop: suggest → user starts it → logs in meds → next draw shows whether it
  worked. One timeline.

**Data-model mapping (§2.2):** meds/supplements = **DURATION** (dose + start +
optional end).

**Gate:** add/stop a med; a low marker yields a sourced suggestion.
