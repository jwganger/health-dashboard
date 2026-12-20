# data/live/ — the working SQLite file lives HERE

**PER-PERSON. Never copied between people. Starts EMPTY in this repo.**

On the Pi this directory sits on the **SSD** and is **app-controlled** (BUILD_SPEC
§1.2). The live database file (`DB_FILE` from `.env`, e.g. `health.db`) is created
here at the skeleton slice.

**Hard rules:**
- The live DB **NEVER** runs out of a synced/cloud folder — that risks corruption
  (§1.2). OneDrive only ever sees *finished copies* made by `scripts/backup.sh`.
- This folder is intentionally empty in the repo. A second install (the wife's)
  gets a **fresh empty** `data/live/` — she builds her own history (§9).
- Do not commit any real DB file here.
