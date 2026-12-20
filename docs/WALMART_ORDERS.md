# WALMART_ORDERS.md — getting Walmart orders into the pantry

Every route ends at the same place: a pending order on the Pantry page with a
checkbox per line. **Nothing is stocked until you approve it.** Paper towels and
other non-food lines arrive already unchecked.

## Route 1 — paste (works now, no setup)

1. Open the Walmart order email, or your order on walmart.com.
2. Select all, copy.
3. Pantry page → **Add a Walmart order** → paste → **Read order**.
4. Check the lines above, fix any quantity, **Add to pantry**.

## Route 2 — automatic from a mailbox (optional)

The Pi reads order emails on its own every 30 minutes.

**It has to be a Gmail inbox.** The original plan was Hotmail, but Microsoft
stopped allowing password and app-password mail access for Hotmail/Outlook.com
accounts (fully enforced 30 April 2026). If your Walmart emails go to Hotmail,
add an Outlook rule that forwards mail from `walmart.com` to your Gmail.

One-time setup:

1. Google Account → Security → turn on 2-Step Verification (if it isn't).
2. Google Account → Security → **App passwords** → create one called "dashboard".
3. On the Pi, add to `~/health-dashboard/config/.env`:
   ```
   MAIL_USER=your@gmail.com
   MAIL_APP_PASSWORD=the 16 letters Google showed you
   ```
4. Add the schedule (`crontab -e`):
   ```
   */30 * * * * /usr/bin/python3 ~/health-dashboard/scripts/walmart_pull.py >> ~/walmart_pull.log 2>&1
   ```

It only reads unread mail **from walmart.com with "order" in the subject**, marks
each one read after queuing it, and never queues the same order number twice.

## Known limitation

The reader was written from the usual shapes of Walmart order text, not from one
of your real emails. The first real order is the real test. The original text of
every order is stored with it, so if a line comes out wrong, that text is what
gets used to fix the reader.
