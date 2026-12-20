# AGENTS.md — orientation for any AI session

You are a Cowork/Claude session that has just landed in this repo. This file
exists so you can find everything without re-deriving it from chat history.
**Chat history is not a source of truth. This repo is.**

## Read these, in this order, before doing anything

0. **`docs/AS_BUILT.md` — READ FIRST if the Pi already exists.** It records the live
   machine's actual state (SSH address, OS, hostname, what's done) and how setup
   really happened. It supersedes `SETUP_GUIDE.md` for anything about the running
   machine. As of **2026-06-18** the app is **deployed and live** on the Pi
   (`ssh piuser@<pi-lan-ip>`), reachable from anywhere over Tailscale at
   `http://<pi-tailscale-ip>:8080`, always-on via systemd, with nightly local backups +
   a laptop-pull to the OneDrive cloud.
1. `docs/BUILD_SPEC.md` — the authoritative spec. LOCKED sections are decided;
   do not re-litigate them. Read §0 (working agreement) and §8.4 (build
   sequence) first.
2. `docs/DECISIONS.md` — what has already been decided and when. Append here when
   a new decision locks; never silently contradict it.
3. `docs/REBUILD_GUIDE.md` — the mechanical "stand it up from zero" procedure.
4. The `README.md` in whatever `app/modules/<x>/` you are about to touch — each
   module states its own purpose, its data-model mapping, and its gating test.

## The rules you inherit (from BUILD_SPEC §0 — non-negotiable)

1. **Nothing is "done" without a passing test the user can see run.** Code runs
   or throws; a test passes or fails; a row is in the DB or it isn't. Use that
   ground truth.
2. **Build in small, independently verifiable slices.** One working piece,
   confirmed, before the next.
3. **The orchestrator coordinates; it does not take over subagent work.** Verify
   each subagent's output against ground truth, don't assume it.
4. **Every piece must survive being rebuilt from the files alone.** If it can't
   be reproduced from this repo + spec, it isn't finished.
5. **The first deliverable is `docs/SETUP_GUIDE.md`**, not application code. Code
   lands on the Pi only after the user confirms a reachable Pi.

## How to leave the repo for the next session

- If you decided something, add a line to `docs/DECISIONS.md` (decision + date).
- If you finished a build slice, note its passing gate in `docs/DECISIONS.md`.
- If you created a new module or file, make sure it has a header/README stating
  its purpose and how it's tested.
- Never put live data or secrets in `config/*.example.*` or in `data/live/`
  inside this repo — those are templates and an empty slot, respectively.
- **Don't run `npm install` inside the OneDrive folder** — it syncs 38 MB of
  `node_modules` to the cloud. Copy the repo to a temp folder to run tests.

## Where the moving parts live (quick index)

| You want to… | Go to |
|--------------|-------|
| Understand the whole system | `docs/BUILD_SPEC.md` |
| Set up the hardware | `docs/SETUP_GUIDE.md` |
| Rebuild from zero | `docs/REBUILD_GUIDE.md` |
| See what's decided | `docs/DECISIONS.md` |
| Touch a feature | `app/modules/<feature>/README.md` |
| Understand the data shapes | `docs/BUILD_SPEC.md` §2.2 + `app/shared/` |
| Change backup/restore | `scripts/backup.sh`, `scripts/restore.sh` |
| Build a second person's install | **`docs/WIFE_INSTALL.md`** (full runbook) + `docs/BUILD_SPEC.md` §9 |
| Touch the food inventory | **`docs/PANTRY_SPEC.md`** + `app/modules/pantry/README.md` |
| Deploys / auto-deploy | `update.ps1` + `scripts/autodeploy.ps1` (installed once by `scripts/install-autodeploy.ps1`) |
| Walmart orders into the pantry | `docs/WALMART_ORDERS.md` + `app/modules/pantry/walmart.ts` |
| Anything involving "today" | **`app/shared/dates.ts` — never use `toISOString()` for the current date** (7pm UTC rollover bug, 2026-09-24) |
| Touch the exercise routine | **`docs/EXERCISE_SPEC.md`** + `app/modules/exercise/index.ts` |
| Touch the coach / recommendations | **`docs/GUIDANCE_SPEC.md`** + `app/modules/guidance/README.md` |
| Understand why the coach exists | `docs/RESEARCH_GUIDANCE.md` (market research, 2026-08-08) |

## Reuse pitfalls for a second person (the wife) — read before copying

The reuse boundary is "`app/`, `scripts/`, `docs/`, `tests/` verbatim; `config/` +
`data/live/` per-person." A few files carry the OWNER's specifics and must be
refreshed/replaced for her (full steps in `docs/WIFE_INSTALL.md`):

- `config/starter.json` — owner's weight/goal/meals/blocks (git-ignored; replace).
- `config/profile.json` — owner's cuisines/planner settings (create hers).
- `app/modules/nutrition/profile.ts` `OWNER_PROFILE` — a **fallback only**; do NOT
  edit it for her. Her `config/profile.json` overrides it at boot.
- `scripts/health-dashboard.service` — `User=` + paths (substitute for her).
- `update.ps1`, `backup-pull.ps1` — the `$Pi`/`$Dest` targets (her Pi + folder).

## Open build-time decisions (not yet locked — see DECISIONS.md)

- Backup **encryption** method (transport is decided: laptop-pull → OneDrive cloud).
- Garmin sync route: Health API partner program vs. Connect MCP/local-credential.

(Frontend approach is now locked: Node built-in `http` + a single-file vanilla
HTML/TS UI. Decide remaining open items *at the slice that needs them*, then record
the choice in `docs/DECISIONS.md`.)
