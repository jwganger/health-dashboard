# SETUP_GUIDE.md — stand up the Pi (human, one-time)

> **⚠️ The owner's Pi is already set up and the app is live (as of 2026-06-18). For
> the live machine, read `docs/AS_BUILT.md`, not this file.** This guide is the
> *original plan*; the actual setup went differently (the kit's NVMe was pre-loaded,
> the headless route was impossible, and setup was finished with a monitor +
> keyboard).
>
> **Building the wife's install? Use `docs/WIFE_INSTALL.md`** — it's the complete,
> lessons-included runbook and supersedes this guide. The single most important
> lesson: **if her kit ships a pre-loaded NVMe (like the owner's CanaKit did), the
> headless SD/USB route is impossible — plan a one-time monitor + USB keyboard for
> first boot.** Also note §5 below (OneDrive-on-the-Pi) was **superseded**: backups
> go off-device via a laptop pull to OneDrive instead (see AS_BUILT "Cloud backup").

This is the **first deliverable** and the **first thing that happens**. No
application code runs until the end of this guide produces a *reachable Pi*.

You do the physical/account steps below. When the final check passes (you can
reach the Pi from your iPhone over Tailscale), tell the agent "Pi is reachable"
and code deployment begins (BUILD_SPEC §8.4, slice 2).

Everything here is one-time. Budget ~1–2 hours, most of it unattended (OS flashing
and updates).

---

## 0. Shopping list

Buy these. Quantities are for one Pi that will host **both** dashboards.

- **Raspberry Pi 5, 8GB RAM** — the host. (8GB is specified; don't substitute 4GB.)
- **Official Raspberry Pi 5 case** (or any case with a fan — the Pi 5 runs warm).
- **Official Raspberry Pi 5 27W USB-C power supply.** Use this one specifically;
  underpowered supplies cause SSD/USB instability.
- **SSD for the live data + OS.** Two common routes:
  - *Simplest:* a USB 3.0 SSD (2.5" SATA SSD in a USB 3 enclosure, or a USB
    NVMe enclosure). Plug into a blue USB 3 port.
  - *Cleaner:* an NVMe SSD on a Pi 5 M.2 HAT. More setup, tidier result.
  - Either is fine. 256GB is plenty for 1–2 users of this data; 500GB gives
    headroom. **Do not run the live database from the microSD card** (BUILD_SPEC
    §1.2).
- **A microSD card (16–32GB)** — only if you boot the OS from SD and keep the SSD
  for data. If you boot the OS *from the SSD*, you may still want a small SD card
  for the initial flash. Either layout works; "OS on SSD, data on same SSD" is the
  simplest single-disk setup.
- **Ethernet cable** (recommended — plug the Pi into your router for a stable,
  always-on connection). Wi-Fi works but wired is more reliable for an
  always-on host.

---

## 1. Flash the operating system

1. On your PC, install **Raspberry Pi Imager** from the official Raspberry Pi
   website.
2. Choose:
   - Device: **Raspberry Pi 5**
   - OS: **Raspberry Pi OS (64-bit)** — the Lite (no-desktop) variant is enough
     since this is a headless server, but the full version is fine too.
   - Storage: your SSD (or SD card if doing OS-on-SD).
3. Before writing, open **Edit Settings** (the gear / "OS customisation") and set:
   - **Hostname:** `health-pi` (any name; this guide assumes `health-pi`).
   - **Username + password:** create your login (write it down).
   - **Enable SSH** (password or key). This lets the agent and you reach a shell.
   - **Wi-Fi** (only if not using Ethernet) + your country/locale.
4. Write the image. This takes several minutes.

> **Booting from SSD:** Pi 5 can boot directly from a USB SSD or NVMe. If it
> doesn't boot from the SSD on first try, boot once from an SD card and run
> `sudo raspi-config` → Advanced → Boot Order → USB/NVMe first, or update the
> bootloader. The "OS on SD, data on SSD" layout sidesteps this entirely.

---

## 2. First boot

1. Put the SSD (and/or SD card) in the Pi, connect Ethernet to your router,
   connect the official power supply **last**.
2. Give it 2–3 minutes on first boot.
3. From your PC, open a terminal and connect:
   ```
   ssh <your-username>@health-pi.local
   ```
   If `health-pi.local` doesn't resolve, find the Pi's IP in your router's device
   list and use that instead.
4. Update the OS:
   ```
   sudo apt update && sudo apt full-upgrade -y
   sudo reboot
   ```

---

## 3. Confirm the SSD is the data disk

The live database must live on the SSD, app-controlled (BUILD_SPEC §1.2).

1. Identify disks: `lsblk`
2. If the SSD is a separate disk from the OS, mount it at a stable path (the agent
   will use this in `config/.env`). A typical target is `/srv` on the SSD.
3. If OS-and-data are both on the one SSD, you're already done — note that the
   install root (e.g. `/srv/health-owner`) sits on the SSD.

Write down the SSD mount path; the agent needs it for `DATA_DIR` in `.env`.

---

## 4. Tailscale (private remote access)

This is what lets your iPhone reach the Pi from anywhere, with nothing exposed to
the public internet (BUILD_SPEC §1.3).

1. Create a free Tailscale account (tailscale.com) if you don't have one. Sign in
   with whatever identity you'll also use on your iPhone.
2. On the Pi:
   ```
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up
   ```
   Follow the printed URL to authenticate the Pi into your tailnet.
3. Note the Pi's Tailscale name/IP: `tailscale ip -4` (a `100.x.y.z` address) and
   `tailscale status`.
4. Install the **Tailscale app on your iPhone**, sign in with the **same**
   account, and turn it on.

---

## 5. OneDrive on the Pi (backup target)

Backups push *finished database copies* to OneDrive nightly (BUILD_SPEC §1.3).
The live DB never lives in OneDrive — only finished copies (§1.2).

> **Heads-up (real gotcha):** there is no official Microsoft OneDrive client for
> Linux/ARM. The standard, well-maintained open-source client is **abraunegg's
> `onedrive`**. Plan for that rather than expecting an official app.

1. Install the `onedrive` client (per its official install docs for Raspberry Pi
   OS / Debian-ARM).
2. Run `onedrive` once to get the authentication URL; sign into the OneDrive
   account you want backups in; paste the response URL back.
3. Decide on a backup target folder in OneDrive (e.g. `Backups/health-owner/`).
   The agent will set `ONEDRIVE_BACKUP_DIR` in `.env` to match.
4. You do **not** need full bidirectional sync of the whole drive — the backup
   script only needs to *place finished files* into the backup folder. Configure
   the client to sync just that folder (a sync-list / `--single-directory` style
   setup) to keep it lightweight.

If OneDrive-on-Linux proves fiddly, that's expected — flag it to the agent and the
backup transport can be revisited (it's an open build-time decision per
BUILD_SPEC §10), but the *destination is OneDrive* is locked.

---

## 6. The gate — confirm a reachable Pi

This is the pass/fail that ends slice 1 (BUILD_SPEC §8.4). All four must be true:

- [ ] Pi powers on and stays on (always-on host).
- [ ] You can SSH into it from your PC.
- [ ] **From your iPhone, with Tailscale on,** you can reach the Pi — e.g. in
      Safari go to `http://health-pi:8080` (it will fail to load *content* because
      no app exists yet, but the connection should reach the Pi, not time out). A
      simpler check: install the Tailscale app, confirm the Pi shows as
      "Connected," and ping its `100.x` address from a network tool, or SSH from a
      terminal app.
- [ ] The SSD is mounted and you know its path; OneDrive is signed in and you know
      the backup folder.

When these pass, tell the agent: **"Pi is reachable"** plus the SSD mount path and
the OneDrive backup folder. The agent then proceeds to BUILD_SPEC §8.4 slice 2
(skeleton) and code lands on the Pi.

---

## Notes for the agent reading this later

- The user's hardware completion is the precondition for *all* code deployment.
  Do not start slice 2 until the user confirms the gate above.
- Capture the SSD mount path and OneDrive backup folder into `config/.env` (from
  `.env.example`) before running `scripts/setup.sh`.
- Two installs share this one Pi (BUILD_SPEC §8.3): `/srv/health-owner/` and
  `/srv/health-wife/`, each on its own Tailscale-reachable port.
