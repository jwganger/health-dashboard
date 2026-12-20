# GARMIN.md — get your Forerunner data onto the dashboard

A small script on the Pi reads your Garmin Connect data and posts your **steps,
resting HR, sleep, stress, Body Battery, SpO2, calories, distance** into the
dashboard every ~20 minutes while you're awake (3:30am–8:00pm). It's as fresh as your watch's last sync to
your phone — usually minutes behind, not second-by-second (a self-hosted dashboard
can't get a true live feed; see the note at the bottom).

**Prerequisite:** your phone's Garmin Connect app must be syncing the watch — that's
what puts your data in Garmin's cloud for the Pi to read.

**Garmin Index S2 smart scale:** the same puller also pulls your body composition
(body fat %, muscle mass, body water %, bone mass, BMI) whenever you weigh in, and
shows it on the private Weight & body page (fat % and muscle also chart on Trends).
No extra setup — just pair the scale to the same Garmin Connect account, and make
sure it's syncing to your phone. The Pi converts Garmin's gram masses to pounds.

## One-time setup (on the Pi, over SSH)

1. Install the library:
   ```bash
   pip install garminconnect --break-system-packages
   ```
2. Sign in once (saves a reusable token so your password is never stored):
   ```bash
   python3 ~/health-dashboard/scripts/garmin_login.py
   ```
   Enter your Garmin email + password. If you use 2-factor, it'll prompt for the code.
3. Test a pull:
   ```bash
   python3 ~/health-dashboard/scripts/garmin_pull.py
   ```
   You should see `Posted N metrics`. Then open the dashboard → **Wearable**.

## Run it automatically while you're awake (3:30am–8:00pm)

```bash
crontab -e
```
Add these three lines — together they run every 20 minutes from 3:30am through 8:00pm:
```
30,50 3 * * * python3 /home/piuser/health-dashboard/scripts/garmin_pull.py >> /home/piuser/health-dashboard/garmin.log 2>&1
*/20 4-19 * * * python3 /home/piuser/health-dashboard/scripts/garmin_pull.py >> /home/piuser/health-dashboard/garmin.log 2>&1
0 20 * * * python3 /home/piuser/health-dashboard/scripts/garmin_pull.py >> /home/piuser/health-dashboard/garmin.log 2>&1
```
(First pull at 3:30am, last at 8:00pm. Three lines are needed only because cron can't express a 3:30 start in one.)

## Notes

- The puller **reuses the saved token** and only this conservative cadence — well
  within Garmin's limits, so your account won't get flagged.
- If a pull ever fails with an auth error, re-run `garmin_login.py` to refresh the token.
- **Why not truly live?** Your watch only syncs to your phone in batches over
  Bluetooth, then to Garmin's cloud; nothing streams all-day data continuously to a
  self-hosted server. Frequent polling can't beat the watch→phone sync cadence, so
  ~20 min is the sweet spot. (Live data *is* available during a recorded workout via
  Garmin LiveTrack — a future add-on if you want it.)

**Past days:** every run also re-reads yesterday's final totals (the schedule stops at 8pm, so evening steps were missed). The first run after 2026-09-29 refills the last 28 days once; delete `~/.garmin_steps_backfill_done` to refill again.
