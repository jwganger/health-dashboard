#!/usr/bin/env python3
# Read Walmart order emails from a mailbox and queue them for approval on the
# Pantry page. Nothing is stocked until the order is approved there.
#
# Setup (docs/WALMART_ORDERS.md):
#   - Walmart order emails must arrive in a GMAIL inbox (directly, or forwarded
#     from Hotmail by an Outlook rule). Microsoft no longer allows password/app-
#     password IMAP for Hotmail/Outlook.com accounts (enforced 2026-04-30).
#   - In config/.env on the Pi:
#       MAIL_USER=you@gmail.com
#       MAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx     (Google Account → Security → App passwords)
#       MAIL_IMAP_HOST=imap.gmail.com             (optional; this is the default)
#   - Cron, e.g. every 30 minutes:
#       */30 * * * * /usr/bin/python3 ~/health-dashboard/scripts/walmart_pull.py >> ~/walmart_pull.log 2>&1
#
# Standard library only. Marks an email read only after the dashboard accepted it.
import os, sys, json, email, imaplib, urllib.request, html, re
from email.header import decode_header

ENV_FILE = os.path.expanduser("~/health-dashboard/config/.env")
ENDPOINT = os.environ.get("DASHBOARD_URL", "http://localhost:8080") + "/api/pantry/orders/import"


def load_env(path):
    vals = {}
    try:
        with open(path) as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                vals[k.strip()] = v.strip().strip('"').strip("'")
    except FileNotFoundError:
        pass
    return vals


def body_text(msg):
    """Plain text of an email; falls back to HTML with the tags stripped."""
    plain, htmlpart = None, None
    for part in msg.walk() if msg.is_multipart() else [msg]:
        ctype = part.get_content_type()
        if part.get_content_maintype() == "multipart":
            continue
        payload = part.get_payload(decode=True)
        if payload is None:
            continue
        text = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
        if ctype == "text/plain" and plain is None:
            plain = text
        elif ctype == "text/html" and htmlpart is None:
            htmlpart = text
    if plain and len(plain.strip()) > 50:
        return plain
    if htmlpart:
        t = re.sub(r"(?is)<(script|style).*?</\1>", " ", htmlpart)
        t = re.sub(r"(?i)<br\s*/?>|</(p|div|tr|li|h\d|td)>", "\n", t)
        t = re.sub(r"<[^>]+>", " ", t)
        return html.unescape(t)
    return plain or ""


def subject_of(msg):
    parts = []
    for text, enc in decode_header(msg.get("Subject", "")):
        parts.append(text.decode(enc or "utf-8", errors="replace") if isinstance(text, bytes) else text)
    return "".join(parts)


def post(text):
    data = json.dumps({"text": text, "source": "email"}).encode()
    req = urllib.request.Request(ENDPOINT, data=data, headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode())


def main():
    env = {**load_env(ENV_FILE), **os.environ}
    user, pw = env.get("MAIL_USER"), env.get("MAIL_APP_PASSWORD")
    host = env.get("MAIL_IMAP_HOST", "imap.gmail.com")
    if not user or not pw:
        print("MAIL_USER / MAIL_APP_PASSWORD not set in config/.env — nothing to do. "
              "You can still paste orders on the Pantry page.")
        return

    box = imaplib.IMAP4_SSL(host)
    box.login(user, pw.replace(" ", ""))
    box.select("INBOX")
    typ, data = box.search(None, '(UNSEEN FROM "walmart.com")')
    ids = data[0].split() if typ == "OK" and data and data[0] else []
    queued = 0
    for num in ids:
        typ, raw = box.fetch(num, "(BODY.PEEK[])")        # PEEK: don't mark read yet
        if typ != "OK":
            continue
        msg = email.message_from_bytes(raw[0][1])
        subj = subject_of(msg).lower()
        if "order" not in subj:                            # skip Walmart marketing mail
            continue
        try:
            res = post(subject_of(msg) + "\n" + body_text(msg))
        except Exception as e:  # noqa: BLE001 — dashboard down: leave unread, retry next run
            print("could not reach the dashboard:", e)
            break
        if res.get("ok"):
            box.store(num, "+FLAGS", "\\Seen")
            queued += 0 if res.get("duplicate") else 1
            print(f"queued: {subject_of(msg)} ({res.get('lines')} items)")
        else:
            box.store(num, "+FLAGS", "\\Seen")             # unreadable order: don't retry forever
            print(f"couldn't read items from: {subject_of(msg)} — {res.get('reason')}")
    box.logout()
    print(f"done — {queued} new order(s) waiting for approval.")


if __name__ == "__main__":
    try:
        main()
    except imaplib.IMAP4.error as e:
        sys.exit(f"Mailbox login failed ({e}). Check MAIL_USER and MAIL_APP_PASSWORD.")
