#!/usr/bin/env python3
# One-time Garmin sign-in. Run once on the Pi:
#     python3 ~/health-dashboard/scripts/garmin_login.py
# login(TOKENSTORE) signs in AND saves a reusable token to ~/.garminconnect, so the
# puller never needs your password again. (2-factor is handled if your account uses it.)
import sys
from getpass import getpass

try:
    from garminconnect import (
        Garmin,
        GarminConnectTooManyRequestsError,
        GarminConnectAuthenticationError,
    )
except ImportError:
    sys.exit("Install first:  pip install garminconnect --break-system-packages")

TOKENSTORE = "~/.garminconnect"

email = input("Garmin email: ").strip()
password = getpass("Garmin password: ")

try:
    try:
        g = Garmin(email=email, password=password,
                   prompt_mfa=lambda: input("2-factor code: ").strip())
    except TypeError:  # older library without the prompt_mfa argument
        g = Garmin(email=email, password=password)
    g.login(TOKENSTORE)  # authenticates AND saves the token to TOKENSTORE
except GarminConnectTooManyRequestsError:
    sys.exit("Garmin is rate-limiting logins right now (429). Wait ~30-60 minutes, "
             "then run this again. Don't retry repeatedly — that extends the block.")
except GarminConnectAuthenticationError:
    sys.exit("Wrong Garmin email or password — try again.")

print(f"Signed in. Token saved to {TOKENSTORE} — your password is not stored.")
