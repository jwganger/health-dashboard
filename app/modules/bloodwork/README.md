# module: bloodwork

**Spec:** BUILD_SPEC §3. **Build slice:** §8.4 #4. **Status:** stub (not built).

What it does: manual panel entry first — pick a date, run down the usual markers,
enter values (~10 min, ~6×/year). Standard panels (lipid, metabolic, CBC, …) ship
pre-seeded as DEFINITIONs from `data/seed/`; the user adds anything unusual. PDF
extraction is a LATER optional enhancement, never a dependency.

**Data-model mapping (§2.2):** a draw = **EVENT**; each marker = **READING**; the
reference range is stored **per-reading** (never hardcoded on the DEFINITION).

**Gate:** log a draw and see the markers persisted (read them back via `tests/`).

Depends on: data model (slice 3) + seeded definitions in `data/seed/`.
