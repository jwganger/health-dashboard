# app/shared/ — shared TypeScript types & contracts

The single source of truth for the data model, imported by both `backend/` and
`frontend/` so they cannot drift apart (BUILD_SPEC §2.1 rationale).

Will hold the **five core shapes** (BUILD_SPEC §2.2):

- **DEFINITION** — what a thing IS (name, unit, default range). Set once.
- **READING** — value + unit + timestamp → DEFINITION, optional → EVENT. The bulk
  of all data.
- **EVENT** — an occurrence grouping many readings (blood draw, meal, visit) +
  date + source.
- **DURATION** — a span, not a moment (meds/supplements: dose + start + optional
  end).
- **TARGET** — a number + direction, measured against readings (goals).

**Critical rule to encode here:** the reference range lives on the READING/EVENT,
**not** on the DEFINITION (§2.2). Built at slice 3; gate = insert/read each shape
via `tests/`.

Status: stub (no types yet).
