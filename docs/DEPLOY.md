# DEPLOY.md — put the app on the Pi (runbook)

The app is built and tested. This gets it running on the Pi. Do it from the
**laptop** (Windows PowerShell), since only the laptop can reach the Pi. Budget
~15 minutes, most of it `npm install` on the Pi.

The Pi is `piuser@<pi-lan-ip>` (re-check the IP with `hostname -I` on the Pi if
it moved). Replace the IP below if needed.

> **Already deployed (2026-06-18).** This runbook records how the **owner's** install
> was done; it's kept for reference and disaster recovery. The commands below are
> owner-specific (`piuser@<pi-lan-ip>`, `/home/piuser/...`). To deploy the
> **wife's** install, follow `docs/WIFE_INSTALL.md` and substitute her
> user/host/paths throughout.

---

## 1. Copy the repo to the Pi (PowerShell, on the laptop)

```powershell
scp -r "$env:USERPROFILE\OneDrive\health-dashboard" piuser@<pi-lan-ip>:~/
```

Enter your Pi password when asked. (This copies the source; there's no
`node_modules` to copy — the Pi builds that next.)

## 2. SSH into the Pi

```powershell
ssh piuser@<pi-lan-ip>
```

Everything from here runs **on the Pi**.

## 3. Install Node 22 (required — the app uses Node's built-in SQLite)

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node --version      # expect v22.x
```

## 4. Install dependencies and prove it passes on the Pi

```bash
cd ~/health-dashboard
npm install
npm test             # should report 61 passing
```

If the tests pass here, the app is good on this machine.

## 5. Configure (`config/.env`)

```bash
cp config/.env.example config/.env
nano config/.env
```

Set at least:

- `DATA_DIR=/home/piuser/health-dashboard/data/live`  (on the NVMe — the live DB lives here)
- `DB_FILE=health.db`
- `PORT=8080`
- `ONEDRIVE_BACKUP_DIR=/home/piuser/health-dashboard/backups`  (point at your OneDrive-synced folder once OneDrive is set up; a local folder is fine until then)
- `USDA_FDC_API_KEY=`  (optional — free key at fdc.nal.usda.gov makes USDA food search work; Open Food Facts/barcode works without it)
- `STARTER_FILE=config/starter.json`  (loads your starting weight and goal, your breakfasts, 1800 calorie goal, etc. on first run)

## 6. First run — see it in a browser

```bash
npm run dev
```

From any device on your Wi-Fi, open **http://<pi-lan-ip>:8080**. You should see
the dashboard. Press `Ctrl+C` to stop, then set it up to run on its own:

## 7. Make it always-on (systemd)

```bash
sudo cp scripts/health-dashboard.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now health-dashboard
systemctl status health-dashboard      # should say active (running)
```

It now starts automatically on boot and restarts if it crashes.

## 8. Nightly backups

```bash
crontab -e
```

Add this line (backup at 2:15am daily):

```
15 2 * * * /home/piuser/health-dashboard/scripts/backup.sh >> /home/piuser/health-dashboard/backup.log 2>&1
```

Restore anytime with `./scripts/restore.sh` (latest) or `./scripts/restore.sh <file>`.

## 9. Reach it from anywhere (Tailscale) — DONE

Installed 2026-06-18. The Pi and the iPhone are on the tailnet
`<tailscale-account-email>`; the Pi's Tailscale IP is **`<pi-tailscale-ip>`**, so the
dashboard is reachable from anywhere at **`http://<pi-tailscale-ip>:8080`** and the DHCP
IP no longer matters. (For reference, the install was:
`curl -fsSL https://tailscale.com/install.sh | sh` then `sudo tailscale up`, sign
in, then the Tailscale app on the phone with the same account.)

---

## Updating later

When the code changes, re-copy and restart:

```powershell
scp -r "$env:USERPROFILE\OneDrive\health-dashboard\app" piuser@<pi-lan-ip>:~/health-dashboard/
```
```bash
ssh piuser@<pi-lan-ip> 'cd ~/health-dashboard && npm install && npm test && sudo systemctl restart health-dashboard'
```

(Or, from a Mac/Linux/WSL shell, just `./scripts/deploy.sh piuser@<pi-lan-ip>`.)

## If something's off

- Tests fail on the Pi but pass in the repo → almost always Node < 22. Re-check `node --version`.
- Page won't load → `systemctl status health-dashboard` and `journalctl -u health-dashboard -n 50`.
- Can't SSH → confirm the Pi's IP with a monitor + `hostname -I`, or check your router.
