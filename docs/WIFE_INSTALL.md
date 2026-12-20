# WIFE_INSTALL.md — build a second person's dashboard from this repo

This is the complete, start-to-finish runbook for standing up a **second
identical dashboard** (here: the wife's) from this same repo. It folds in every
lesson the owner's build learned the hard way. A fresh Cowork/AI session can
follow this top to bottom.

**The golden rule (BUILD_SPEC §8.2 / §9):** this is a **copy, not a rebuild.**
`app/`, `tests/`, `scripts/`, `docs/` are reused **verbatim**. Only `config/` and
`data/live/` are per-person. You should write **zero** application code.

---

## 0. What is the same vs. what is hers

| Reused verbatim (do NOT edit for her) | Per-person (create fresh for her) |
|---|---|
| `app/` (all modules + backend + frontend) | `config/.env` (her paths, port, creds) |
| `tests/` | `config/profile.json` (her cuisines + planner settings) |
| `scripts/*.sh` (logic) | `config/starter.json` (her weight/goal/meals/blocks/goals) |
| `docs/` | `data/live/` (starts empty — she has no history) |
| `package.json`, `tsconfig.json` | the systemd unit's `User=`/paths, and the `*.ps1` deploy targets |

**Do NOT reuse any of the owner's personal data.** Specifically, ignore/replace:
`config/starter.json` (owner's weight and goal, his breakfasts, his blocks),
`config/profile.json` if present (owner's cuisines), and treat
`OWNER_PROFILE` in `app/modules/nutrition/profile.ts` as a fallback only — you do
**not** edit it; her `config/profile.json` overrides it at boot.

---

## 1. Hardware / host (one-time)

Her dashboard can live on **her own Pi** (simplest, recommended) or as a second
walled-off install on the owner's Pi (different port + install dir, BUILD_SPEC §8.3).

> **HARD-WON LESSON — read before touching hardware.** The owner's CanaKit shipped
> with a **pre-loaded Raspberry Pi OS on the NVMe**, and the Pi 5 **boots NVMe
> before USB**. That makes the "flash a headless SD/USB image" route **impossible**
> on that kit (the pre-loaded NVMe always wins; the Pi 5 ROM won't load
> `recovery.bin` from USB; the closed case exposed no microSD slot). **If her kit is
> the same, do NOT attempt the headless route.** Plan a one-time **monitor +
> micro-HDMI + USB keyboard** first boot: power on normally, complete the on-screen
> first-boot wizard (create her user, join Wi-Fi), then open a terminal and
> `sudo systemctl enable --now ssh`. Monitor/keyboard come off after that. Full
> story in `docs/AS_BUILT.md`. (If her kit ships blank media instead, the headless
> `SETUP_GUIDE.md` route is fine.)

End state of this step: her Pi is on, you know her username, and you can
`ssh <her-user>@<her-pi-ip>` (find the IP with `hostname -I` on the Pi).

---

## 2. Copy the repo to her Pi

From the laptop that can reach her Pi (PowerShell example):

```powershell
scp -r "<path-to-this-repo>" <her-user>@<her-pi-ip>:~/
```

Then SSH in. Everything below runs **on her Pi** unless noted.

> **Permissions gotcha (the owner hit this):** a freshly-copied tree can land
> read-only. Before installing, run:
> `chmod -R u+rwX ~/health-dashboard && chmod +x ~/health-dashboard/scripts/*.sh`

---

## 3. Node 22 + dependencies + prove the tests pass

The app uses Node's built-in `node:sqlite`, so **Node 22+ is required** (the OS
default is older).

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node --version            # expect v22.x
cd ~/health-dashboard
npm install
npm test                  # GATE: should report all tests passing (94 as of 2026-06-20)
```

If the tests pass on her Pi, the system is sound on her machine.

---

## 4. Her config (the only per-person authoring)

### 4a. `config/.env`
```bash
cp config/.env.example config/.env
nano config/.env
```
Set: `DATA_DIR` (on her SSD, e.g. `/home/<her-user>/health-dashboard/data/live`),
`DB_FILE=health.db`, `PORT` (**8080** on her own Pi; **8081** if sharing the owner's
Pi — §8.3), `STARTER_FILE=config/starter.json`,
`PROFILE_FILE=config/profile.json`, `ONEDRIVE_BACKUP_DIR` (her backup folder), and
optionally `USDA_FDC_API_KEY`.

### 4b. `config/profile.json` — drives her meal planner
```bash
cp config/profile.example.json config/profile.json
nano config/profile.json
```
Collect **her** food/cuisine preferences in a fresh conversation (do not reuse the
owner's §5.5). The planner reads `cuisineProfile` (yes/lightOnly/no) and
`plannerSettings` (`anchorProteins`, `mealsPerDay`, `cookDaysPerWeek`). Absent →
the planner would fall back to the owner's profile, so **make sure this file
exists** for her.

### 4c. `config/starter.json` — her first-run seed data
```bash
cp config/starter.example.json config/starter.json
nano config/starter.json
```
Fill in **her** current weight + goal, her own go-to meals (`userMeals`), her
current breakfast, her blocked foods, her calorie goal, and macro goals. This is
applied once on first run. **Delete the owner's `config/starter.json` first if it
got copied** — it has his data.

---

## 5. First run, then always-on

```bash
npm run dev                      # visit http://<her-pi-ip>:<port> — confirm it loads, Ctrl+C
```

Make it a service (edit the unit for her user/paths first — the file is
self-documenting at the top):
```bash
sed -e "s/piuser/$USER/g" \
    -e "s#/home/piuser/health-dashboard#$PWD#g" \
    scripts/health-dashboard.service | sudo tee /etc/systemd/system/health-dashboard.service
sudo systemctl daemon-reload
sudo systemctl enable --now health-dashboard
systemctl status health-dashboard      # active (running)
```
(If sharing the owner's Pi, give her unit a distinct name, e.g.
`health-wife.service`, and a distinct PORT.)

---

## 6. Backups (local + cloud)

Local nightly snapshot on her Pi:
```bash
crontab -e
# 2:15am daily:
15 2 * * * /home/<her-user>/health-dashboard/scripts/backup.sh >> /home/<her-user>/health-dashboard/backup.log 2>&1
```
Off-device (cloud) copy from the laptop: copy `backup-pull.ps1`, change `$Pi` to
her `user@pi` and `$Dest` to a **distinct** folder (e.g.
`…\OneDrive\health-backups-wife`), and schedule it (Windows Task Scheduler). Same
pattern the owner uses — see `docs/AS_BUILT.md` "Cloud backup."

---

## 7. Remote access (Tailscale)

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up                # open the printed URL, sign in
tailscale ip -4                  # her Pi's 100.x address
```
Install Tailscale on her phone, sign in with the **same account/tailnet**, turn it
on. Then her dashboard is reachable anywhere at `http://<her-100.x>:<port>`.
(If she shares the owner's tailnet, the owner approves her device; if her own Pi
on her own login, it's independent.)

---

## 8. Optional add-ons (Garmin watch, progress photos)

**Garmin watch (automatic steps / sleep / resting-HR).** If she has a Garmin,
follow `docs/GARMIN.md` on her Pi: it installs the Python `garminconnect`
library, signs in once to save a reusable token, and adds cron lines that pull
her metrics into the dashboard. Adapt the waking-hours cron window and the
`/home/piuser/...` paths to her user/install. No app-code changes — the puller
POSTs to the same `/api/wearable/ingest` endpoint. (The "Garmin Forerunner 165"
label in `app/modules/wearable/index.ts` is cosmetic; change that one string if
her watch is a different model.)

**Progress photos.** Nothing to set up — the Trends page's photo uploader works
out of the box. Photos are stored inside the database, so her nightly DB backup
(§6) already carries them.

---

## 9. Final gate (BUILD_SPEC §8.4 slice 11)

- [ ] `npm test` passes on her install.
- [ ] Her dashboard loads on her phone + laptop over Tailscale.
- [ ] The data she sees is **hers** (her weight/goal/meals), not the owner's.
- [ ] A backup `.db` lands locally and in her OneDrive cloud folder.

When all four are true, the reuse path is proven end-to-end. Append a line to
`docs/DECISIONS.md`.
