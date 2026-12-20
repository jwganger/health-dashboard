# module: wearable

**Spec:** BUILD_SPEC §4. **Build slice:** §8.4 #6. **Status:** stub (not built).

Device: **Garmin Forerunner 165**, chosen for open data access. Capture
EVERYTHING — raw metrics (HR, HRV, steps, sleep + stages, respiration, stress,
SpO2, calories, activities) AND Garmin's computed scores (Body Battery, Sleep
Score, stress score). Capture-all, display-selectively.

**Sync route is an OPEN build-time decision (§10), resolved at this slice:**
Garmin Health API partner program (approval can take weeks) OR a Garmin Connect
MCP/local-credential route. Either feeds the same model. Set `GARMIN_SYNC_ROUTE`
in `.env`.

**Data-model mapping (§2.2):** each metric = a **DEFINITION** with **READING**s.
No new structure.

**Gate:** a real day's metrics land in the DB automatically.
