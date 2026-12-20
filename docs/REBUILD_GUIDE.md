# REBUILD_GUIDE.md — stand this up from zero (for an AI agent)

This is the mechanical procedure to reproduce a working install from **only this
repo + a OneDrive backup**. It is the test of BUILD_SPEC §0 rule 4: "every piece
must survive being rebuilt from the files alone."

If you are a fresh Cowork session, read `AGENTS.md` and `docs/BUILD_SPEC.md`
first, then this.

---

## A. Rebuild an existing install (disaster recovery)

You have: this repo, and a nightly DB backup in OneDrive. The Pi (or a new Pi)
needs to come back to life.

1. Stand up the host per `docs/SETUP_GUIDE.md` (or reuse the existing one).
2. Copy the repo to the install root (e.g. `/srv/health-owner/`).
3. Create `config/.env` from `config/.env.example`; fill in the SSD `DATA_DIR`,
   the `ONEDRIVE_BACKUP_DIR`, the Tailscale port, and any API creds.
4. Create `config/profile.json` from `config/profile.example.json` (the person's
   food/cuisine profile, targets, quit-date). For the owner, the profile content
   is specified in BUILD_SPEC §5.5; the wife's is collected in a fresh session
   (BUILD_SPEC §9).
5. Run `scripts/restore.sh` pointing at the latest OneDrive backup. **Gate:** the
   restored `data/live/` DB opens and the row counts match the backup
   (BUILD_SPEC §8.4 slice 5 gate, applied to real data).
6. Run `scripts/setup.sh` to install deps, build the app, and start the service on
   its Tailscale port.
7. **Gate:** the dashboard loads on PC and iPhone over Tailscale, and the
   pre-restore data is present.

---

## B. Build from scratch (no data yet) — the main build

Follow BUILD_SPEC §8.4 in order. Each slice is gated by a test the user can see
pass. Do not advance past a failing or absent gate.

1. **SETUP_GUIDE + reachable Pi.** User does hardware. Gate: Pi reachable over
   Tailscale. (You don't write code here; you deliver/confirm the guide.)
2. **Skeleton.** Repo structure (this tree), empty SQLite created in
   `data/live/`, backend serves an empty frontend. Gate: page loads on PC +
   iPhone.
3. **Data model.** The five shapes (DEFINITION, READING, EVENT, DURATION, TARGET)
   + per-reading ranges, in `app/shared/` and the DB schema. Gate: insert/read
   each shape via `tests/`.
4. **Bloodwork** (`app/modules/bloodwork/`): manual panel entry + seeded panels
   from `data/seed/`. Gate: log a draw, markers persist.
5. **Backup + restore** (`scripts/backup.sh`, `scripts/restore.sh`): finished DB
   copy to OneDrive; restore on a fresh path. Gate: restore an
   empty-then-populated DB on a fresh path.
6. **Wearable** (`app/modules/wearable/`): Garmin pull (route decided at this
   slice — see open decisions). Gate: a real day's metrics land in the DB
   automatically.
7. **Nutrition** (`app/modules/nutrition/`): logging → recipes → planner →
   health-link, in that sub-order. Gate per sub-piece.
8. **Meds/supplements** (`app/modules/meds-supplements/`): add/stop; lab-triggered
   sourced suggestions. Gate: add/stop a med; a low marker yields a sourced
   suggestion.
9. **Goals/targets** (`app/modules/goals/`) + quit-date milestone. Gate: a target
   shows gap + trajectory.
10. **Genome** (`app/modules/genome/`): leave the stub only.
11. **Second install (wife):** prove the reuse path end-to-end (Section C below).

After each slice's gate passes, append a line to `docs/DECISIONS.md`.

---

## C. Build a second person's install (reuse path)

This must be a **copy operation, not a rebuild** (BUILD_SPEC §9).

➡️ **Full step-by-step runbook: `docs/WIFE_INSTALL.md`** — it folds in every
deployment lesson (pre-loaded-NVMe monitor+keyboard first boot, Node 22, the
read-only `chmod` fix, systemd unit substitution, backups, Tailscale). Use it.
The summary:

1. Copy the repo. `app/`, `scripts/`, `docs/`, `tests/` are unchanged/verbatim.
2. Make a **fresh empty** `data/live/` — the new person starts with no history.
3. Create their per-person `config/` from the templates with **their** details:
   `config/.env`, `config/profile.json` (food/cuisine profile — **loaded at boot**,
   drives the planner), and `config/starter.json` (weight/goal/meals/blocks/goals).
   Collect it all in a fresh session — do **not** reuse the owner's data, and do
   **not** edit `OWNER_PROFILE` in code (her `config/profile.json` overrides it).
4. Install Node 22, `npm install`, configure the systemd unit for her user/paths,
   bring it up — on her own Pi, or as a second walled-off install on the same Pi
   (own DB, own PORT/Tailscale) per BUILD_SPEC §8.3.
5. **Gate:** the same `tests/` suite passes against the new install, and the data
   she sees is hers. Same system, separate data.

---

## Open build-time decisions (resolve at the slice that needs them)

| Decision | Needed at | Constraint |
|----------|-----------|------------|
| Backup encryption method | Slice 5 (backup/restore) | Backups must be restorable on a fresh machine. |
| Garmin sync route (Health API partner vs. Connect MCP/local-credential) | Slice 6 (wearable) | Either must feed the same data model. |
| Exact frontend approach within TypeScript | Slice 2 (skeleton) | Stay TypeScript end-to-end; minimize seams. |

Record each choice in `docs/DECISIONS.md` the moment it's made.
