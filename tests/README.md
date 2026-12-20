# tests/ — ground truth for "done"

Mirrors `app/modules/`. **Nothing is marked done without a passing test the user
can see run** (BUILD_SPEC §0 rule 1). The user guides at the architecture level
and does not read code; correctness is proven here, not by inspection (§2.1).

Each build slice (§8.4) has a gate that is a test in this folder:

| Slice | Gate (the test that must pass) |
|-------|--------------------------------|
| 2 skeleton | page loads on PC + iPhone |
| 3 data model | insert/read each of the five shapes |
| 4 bloodwork | log a draw; markers persist |
| 5 backup/restore | restore an empty-then-populated DB on a fresh path |
| 6 wearable | a real day's Garmin metrics land in the DB automatically |
| 7 nutrition | per sub-piece: logging, recipes, planner, health-link |
| 8 meds/supplements | add/stop a med; a low marker yields a sourced suggestion |
| 9 goals | a target shows gap + trajectory |
| 11 wife install | this whole suite passes against her separate install |

Reusable verbatim across installs (§8.2). Status: stub (no tests yet).
