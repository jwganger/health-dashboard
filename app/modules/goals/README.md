# module: goals

**Spec:** BUILD_SPEC §6.3. **Build slice:** §8.4 #9. **Status:** stub (not built).

A goal = a **TARGET**: a number + direction, measured against real readings.

Kinds:
- **body** — goal weight vs. weigh-ins.
- **lab** — move a marker into/within range vs. draws.
- **habit** — calories / protein / steps vs. planner + watch.

**Display = gap + trajectory** — not just the current value; show the slope toward
the goal.

**Quit-smoking date: 2026-07-02** — tracked as a "days since" milestone among the
other goals. Present, not the centerpiece. Starts counting on the date. Sourced
from `config/profile.json` → `milestones.quitSmokingDate`.

**Data-model mapping (§2.2):** each goal = a **TARGET** measured against
**READING**s.

**Gate:** a target shows gap + trajectory.
