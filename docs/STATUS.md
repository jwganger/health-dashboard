# Health Dashboard

A personal health dashboard: bloodwork, wearable metrics, nutrition + meal
planning, meds/supplements, and goals — self-hosted on a Raspberry Pi 5, served
to PC and iPhone over a private Tailscale network, backed up nightly to OneDrive.

The system is built **once** and reused: it stands up the owner's install first,
then the wife's install second from the same source. Per-person data and config
never mix.

---

## Start here (read in this order)

> **Already built?** If the Pi is already set up, read **`docs/AS_BUILT.md`** first
> — it records the actual live machine (address, OS, hostname, what's done, and how
> setup really happened). The list below is the original plan/spec.

1. **`docs/BUILD_SPEC.md`** — the authoritative specification. Every locked
   decision lives here. If anything elsewhere disagrees with the spec, the spec
   wins.
2. **`docs/SETUP_GUIDE.md`** — the human, one-time hardware steps (buy the Pi,
   flash the OS, SSD, Tailscale, OneDrive). **This is the first deliverable and
   the first thing that must happen.** No application code runs until the Pi is
   reachable.
3. **`docs/REBUILD_GUIDE.md`** — for an AI agent (or future you): how to stand
   this whole thing up from scratch using only this repo.
4. **`docs/DECISIONS.md`** — a one-line log of every locked decision with its
   date. Check here before re-opening a settled question.
5. **`AGENTS.md`** — orientation for any future Cowork/AI session. If you are an
   agent, read that file first.

---

## What's where (top-level map)

| Path | What it holds | Reusable? |
|------|---------------|-----------|
| `docs/` | Spec, setup guide, rebuild guide, decision log | Yes — verbatim |
| `app/` | The system: backend, frontend, shared types, feature modules | **Yes — identical for every person** |
| `app/modules/` | Self-contained, independently testable feature modules | Yes |
| `data/live/` | The working SQLite file (on the Pi SSD). **Empty in this repo.** | **No — per person** |
| `data/seed/` | Standard panel definitions and other shared seeds | Yes (seeds) |
| `config/` | Per-person profile + `.env` (built from the `.example` templates) | **No — per person** |
| `scripts/` | `setup.sh`, `backup.sh`, `restore.sh` | Yes |
| `tests/` | Mirrors `app/modules/`; ground truth for "done" | Yes |

The reuse boundary is the whole point of the layout: **`app/`, `scripts/`,
`docs/`, `tests/` copy verbatim** to build a second person; **`data/live/` and
`config/` are per-person** and start empty/fresh each install. See
`docs/BUILD_SPEC.md` §8.2.

---

## The one rule that overrides everything

Nothing is marked done without a passing test the user can see run. Build in
small, independently verifiable slices. If a step can't be reproduced from this
repo + the spec, it isn't finished. (Full working agreement: `docs/BUILD_SPEC.md`
§0.)

---

## Current build status (as of 2026-06-18)

**The app is built, deployed, and live.** It runs on the Pi as an always-on systemd
service, reachable on the home LAN and **from anywhere over Tailscale**
(`http://<pi-tailscale-ip>:8080`). Nightly backups run on the Pi and are pulled to the
OneDrive cloud from the laptop. 65 tests pass. Remaining work is optional
(real data entry, USDA food-search key, Garmin wearable, and the wife's install).

**For the actual live state, read `docs/AS_BUILT.md` first** — it records what's
really running (addresses, services, backups) and how setup really happened, which
differs from the original plan in `SETUP_GUIDE.md`. To build the **second person's**
install, use **`docs/WIFE_INSTALL.md`**. Per-slice plan and gates:
`docs/BUILD_SPEC.md` §8.4; decision/gate log: `docs/DECISIONS.md`.
