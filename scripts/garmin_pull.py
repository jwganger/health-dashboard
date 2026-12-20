#!/usr/bin/env python3
# Pull today's Garmin metrics and POST them to the dashboard. Runs on a schedule
# (cron, every ~20 min, 3:30am-8pm). Reuses the saved token from garmin_login.py.
#
# Because the schedule stops at 8pm, steps walked after 8pm never arrived and
# every day's total came up short (3,661 vs Garmin's 5,663, 2026-09-29). So each
# run also re-reads YESTERDAY's finished totals, and the first run after this fix
# refills the last 28 days once (which also corrects the step target).
import sys, os, json, datetime, urllib.request
from zoneinfo import ZoneInfo

try:
    from garminconnect import Garmin, GarminConnectTooManyRequestsError
except ImportError:
    sys.exit("Install first:  pip install garminconnect --break-system-packages")

TOKENSTORE = "~/.garminconnect"
BACKFILL_STAMP = os.path.expanduser("~/.garmin_steps_backfill_done")
BACKFILL_DAYS = 28
DAY_TOTALS = {"steps": "totalSteps", "calories": "totalKilocalories",
              "active_calories": "activeKilocalories", "distance_m": "totalDistanceMeters",
              "resting_hr": "restingHeartRate", "stress": "averageStressLevel"}
WEARABLE_ENDPOINT = "http://localhost:8080/api/wearable/ingest"
BODY_ENDPOINT = "http://localhost:8080/api/body/ingest"
GRAMS_TO_LB = 0.00220462


def num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def post(url, payload):
    data = json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data,
                                 headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.read().decode()


def finished_day(g, date):
    """Final whole-day totals for a past date. Posted under THAT date."""
    s = g.get_user_summary(date) or {}
    out = {}
    for k, src in DAY_TOTALS.items():
        v = num(s.get(src))
        if v is not None:
            out[k] = v
    if out:
        post(WEARABLE_ENDPOINT, {"date": date, "metrics": out})
    # Body Battery high and low for the day (the dashboard reads MAX and MIN).
    for src in ("bodyBatteryHighestValue", "bodyBatteryLowestValue"):
        v = num(s.get(src))
        if v is not None:
            post(WEARABLE_ENDPOINT, {"date": date, "metrics": {"body_battery": v}})
    return out


def main():
    g = Garmin()
    try:
        g.login(TOKENSTORE)  # reuse the saved token; no password needed
    except GarminConnectTooManyRequestsError:
        print("Garmin rate-limited (429); will try again next run.")
        return

    # Household date, not the Pi's clock. If the Pi runs on UTC, date.today()
    # flips at 7pm Central and the puller asks Garmin for tomorrow's (empty)
    # day. APP_TZ comes from config/.env; default matches app/shared/dates.ts.
    today = datetime.datetime.now(ZoneInfo(os.environ.get("APP_TZ", "America/Chicago"))).date().isoformat()
    metrics = {}
    d0 = datetime.date.fromisoformat(today)

    # Past days: once, the last 28; after that, just yesterday on every run.
    past = range(1, BACKFILL_DAYS + 1) if not os.path.exists(BACKFILL_STAMP) else [1]
    try:
        for n in past:
            day = (d0 - datetime.timedelta(days=n)).isoformat()
            got = finished_day(g, day)
            if n == 1:
                print(f"Yesterday ({day}) steps: {got.get('steps')}")
        if len(past) > 1:
            open(BACKFILL_STAMP, "w").write(today)
            print(f"Refilled the last {BACKFILL_DAYS} days.")
    except GarminConnectTooManyRequestsError:
        print("Garmin rate-limited during the past-day refill; will retry next run.")
    except Exception as e:  # noqa: BLE001
        print("past-day error:", e)

    try:
        s = g.get_user_summary(today) or {}
        candidates = {
            "steps": s.get("totalSteps"),
            "calories": s.get("totalKilocalories"),
            "active_calories": s.get("activeKilocalories"),
            "resting_hr": s.get("restingHeartRate"),
            "stress": s.get("averageStressLevel"),
            "body_battery": s.get("bodyBatteryMostRecentValue"),
            "spo2": s.get("averageSpo2"),
            "distance_m": s.get("totalDistanceMeters"),
        }
        for k, v in candidates.items():
            v = num(v)
            if v is not None:
                metrics[k] = v
    except Exception as e:  # noqa: BLE001
        print("summary error:", e)

    try:
        sl = g.get_sleep_data(today) or {}
        dto = sl.get("dailySleepDTO") or {}
        secs = num(dto.get("sleepTimeSeconds"))
        if secs:
            metrics["sleep_hours"] = round(secs / 3600, 1)
        overall = (dto.get("sleepScores") or {}).get("overall") or {}
        score = num(overall.get("value"))
        if score:
            metrics["sleep_score"] = score
    except Exception as e:  # noqa: BLE001
        print("sleep error:", e)

    # Body composition from the Garmin Index S2 smart scale (only if weighed in).
    body_metrics = {}
    try:
        bc = g.get_body_composition(today) or {}
        avg = bc.get("totalAverage") or {}
        if not avg:
            dwl = bc.get("dateWeightList") or []
            avg = dwl[-1] if dwl else {}
        mm, bm, wt = num(avg.get("muscleMass")), num(avg.get("boneMass")), num(avg.get("weight"))
        fields = {
            "weight": wt * GRAMS_TO_LB if wt is not None else None,  # scale weight -> weight stream
            "body_fat": num(avg.get("bodyFat")),
            "body_water": num(avg.get("bodyWater")),
            "bmi": num(avg.get("bmi")),
            "skeletal_muscle": mm * GRAMS_TO_LB if mm is not None else None,  # grams -> lb
            "bone_mass": bm * GRAMS_TO_LB if bm is not None else None,
        }
        for k, v in fields.items():
            if v is not None:
                body_metrics[k] = round(v, 1)
    except Exception as e:  # noqa: BLE001
        print("body composition error:", e)

    if not metrics and not body_metrics:
        print("No metrics yet (watch/scale may not have synced to your phone today).")
        return

    if metrics:
        print(f"Posted {len(metrics)} watch metrics:", post(WEARABLE_ENDPOINT, {"date": today, "metrics": metrics}))
    if body_metrics:
        print(f"Posted {len(body_metrics)} body metrics:", post(BODY_ENDPOINT, {"date": today, "metrics": body_metrics}))


if __name__ == "__main__":
    main()
