# AS_BUILT.md — what is ACTUALLY running (read this before SETUP_GUIDE)

**This file records reality. `SETUP_GUIDE.md` records the original plan.** Where
they differ, AS_BUILT wins for anything about the live machine. Last updated
**2026-06-18**.

## TL;DR for a future session

The Pi is **set up and reachable**. Hardware/setup phase is done. Connect from the
owner's laptop with:

```
ssh piuser@<pi-lan-ip>
```

(password is the account password the owner set during the Pi's first-boot wizard —
not stored here). From there, everything else is software over SSH.

---

## The live machine (owner install)

| Thing | Actual value |
|-------|--------------|
| Board | Raspberry Pi 5, 8GB (CanaKit kit) |
| Boot/data drive | Internal **NVMe SSD (256 GB)** — boots from NVMe |
| OS | **Raspberry Pi OS (Debian Trixie), Desktop variant** — kernel `6.12.47+rpt-rpi-2712`, aarch64. This is the image that came **pre-loaded** on the CanaKit NVMe. NOT a custom flash. |
| Hostname | **<pi-hostname>** (default — NOT `health-pi` as the plan assumed) |
| User | **`piuser`** |
| Wi-Fi | Connected to SSID `<wifi-ssid>` (WPA3-Personal) |
| IP address | **`<pi-lan-ip>`** — DHCP, **may change**. If SSH fails, get the current IP by running `hostname -I` on the Pi. |
| SSH | **Enabled & running** (`sudo systemctl enable --now ssh`). Password auth + a laptop key for passwordless deploy. |
| Tailscale | **INSTALLED & up** (v1.98.4). Tailnet `<tailscale-account-email>`, device name <pi-hostname>, **Tailscale IP `<pi-tailscale-ip>`**. iPhone joined the same tailnet → dashboard reachable from anywhere at `http://<pi-tailscale-ip>:8080`. This IP is stable (unlike the DHCP LAN IP). |
| OneDrive on Pi | **NOT used** (no native Linux/ARM client). Off-device backup is done from the laptop instead — see "Cloud backup" below. |

---

## Build status (supersedes the gate list in DECISIONS.md until merged)

- **Slice 1 (reachable Pi): DONE** — reachable over the LAN via SSH **and over
  Tailscale from anywhere** (`<pi-tailscale-ip>`). The spec's full gate ("reachable
  over Tailscale") is now met.
- **Application code (built + tested in the sandbox, NOT yet on the Pi):** the
  full app core is DONE — **34 tests passing**, `tsc` clean, server smoke-tested.
  - Slice 3 data model, 4 bloodwork, 8 meds/supplements+suggestions, 9 goals,
    7 nutrition (logging/recipes/planner/health-link), 2 backend API + responsive
    web UI. Slice 10 genome = documented stub; slice 6 wearable = documented stub.
  - Run it: `cd health-dashboard && npm install && npm test`. Start it:
    `npm run dev` (serves on `PORT`, default 8080) — open `http://<pi>:8080`.
- **DEPLOYED & LIVE (2026-06-18):** the app runs on the Pi at
  **http://<pi-lan-ip>:8080** (LAN) and **http://<pi-tailscale-ip>:8080** (Tailscale,
  from anywhere), as a systemd service `health-dashboard` (auto-starts on boot,
  restarts on crash), Node 22 (nodesource). Nightly backup cron at 2:15am →
  `~/health-dashboard/backups` on the Pi. Passwordless SSH key set up laptop→Pi;
  passwordless `systemctl restart health-dashboard` via
  `/etc/sudoers.d/health-dashboard`. `config/.env` lives only on the Pi (not in the
  repo). 61 tests pass on the Pi.
- **REMOTE ACCESS — DONE (2026-06-18):** Tailscale installed on the Pi and on the
  iPhone (same tailnet, Google login `<tailscale-account-email>`). The dashboard is
  reachable from the phone on cellular at `http://<pi-tailscale-ip>:8080`. This also
  removes the DHCP-IP fragility — the `100.x` address is stable.
- **CLOUD BACKUP — DONE (2026-06-18):** because there's no good OneDrive client for
  the Pi, off-device backup runs from the **laptop**: `backup-pull.ps1` (a Windows
  Scheduled Task) pulls the Pi's `~/health-dashboard/backups/*.db` into
  `…\OneDrive\health-backups`, which OneDrive then syncs to the cloud. So data now
  lives in three places: the Pi SSD, the laptop, and the OneDrive cloud. (Caveat:
  the laptop must be on for the pull to run; the Pi's own nightly cron always keeps
  a current local copy regardless.)
- **To ship a code change:** I edit + sync to this repo, then the owner runs
  **`update.cmd`** (or `update.ps1`) in the repo root from the laptop — it scp's the
  code, `npm install`, and restarts the service. No passwords. ~30 seconds.
- **Still pending (optional / needs owner):** Garmin wearable (slice 6, needs
  auth); USDA food-search key (`USDA_FDC_API_KEY` in `.env` — Open Food Facts
  already works without it); real bloodwork/weigh-ins/meds; the wife's install
  (slice 11 — see `docs/WIFE_INSTALL.md`).
- The foundation scaffold + app core are complete. Stack locked in DECISIONS.md
  (Node 22 + TS + ESM, built-in `node:sqlite`, `node:test` via tsx, Node http + a
  single-file web UI).

## Recommended next steps (optional)

The core is fully live (deployed, always-on, remote access, cloud backup). What's
left is all optional / data-entry:

1. **Use it:** enter real weigh-ins, bloodwork, and meds; set the current breakfast
   and meals as eating habits change.
2. **USDA food search:** drop a free `USDA_FDC_API_KEY` into the Pi's `config/.env`
   to enable USDA text search (barcode/Open Food Facts already works without it).
3. **Garmin wearable (slice 6):** needs an auth route before it can pull metrics.
4. **The wife's install (slice 11):** follow `docs/WIFE_INSTALL.md` — a copy of this
   repo with her own `config/` and a fresh DB.

---

## How setup ACTUALLY happened (and why it took a week)

The original plan was a fully headless setup (flash a custom Lite image to boot
media, Pi comes up on Wi-Fi with SSH pre-enabled). That path was **blocked by this
specific kit**, for reasons worth recording so nobody repeats the ordeal:

- The CanaKit NVMe came **pre-loaded with Raspberry Pi OS**, and the Pi 5 boots
  **NVMe before USB**. So a USB stick with our custom OS never booted — the
  pre-loaded NVMe always won. (Verified: pull the USB stick, Pi still boots.)
- The Pi 5 boot ROM (BCM2712) **will not load `recovery.bin` from USB — only from
  a microSD card.** So the USB-based EEPROM boot-order change (the `pi-bootfix/`
  files in OneDrive) could never run. Dead end.
- The owner's case exposed **no reachable microSD slot**, and the owner would not
  open the case.
- An Ethernet cable would NOT have helped: the pre-loaded OS had SSH off and sits
  at a first-boot wizard that needs a screen, so it's unreachable over the network
  regardless.
- **rpiboot USB mass-storage-gadget** (connect Pi's USB-C to a laptop, hold the
  power button while plugging in — and it MUST be a **direct laptop port, not a
  dock**) did connect and load, but it only ever exposed **empty drive slots
  ("No Media")** — it could not surface the Pi 5's M.2 NVMe even after adding
  `dtparam=pciex1` (see `OneDrive/msg-fix/`). Another dead end (likely power /
  gadget not supporting this external-M.2 layout).
- **What finally worked:** attach a monitor (micro-HDMI) + USB keyboard to the Pi,
  power on normally (wall adapter), complete the on-screen first-boot wizard
  (created user `piuser`, joined Wi-Fi), then enable SSH from the Pi's terminal.
  Monitor/keyboard can now be removed permanently.

**Lesson for a second install (the wife's):** if her kit also has a pre-loaded
NVMe, plan on a one-time monitor + keyboard for first boot from the start — do not
attempt the headless USB/SD route. It cannot work with a pre-loaded NVMe and a
closed case.

---

## Leftover artifacts in OneDrive (safe to ignore or delete)

- `OneDrive/pi-bootfix/` — the USB EEPROM boot-order files. **Did not work** (Pi 5
  ROM won't read recovery.bin from USB). Keepsake only.
- `OneDrive/msg-fix/` — the modified rpiboot mass-storage-gadget (with
  `dtparam=pciex1`). Connected but couldn't surface the NVMe. Keepsake only.

These were dead-end attempts; nothing in the build depends on them.
