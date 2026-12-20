# VOICE_SHORTCUTS.md — talking to the pantry from your iPhone

Three Siri Shortcuts, plus barcode scanning. Built once on the phone, then it's
"Hey Siri, …" with your hands full. Spec: `docs/PANTRY_SPEC.md` §1.12.

Everything below talks to the Pi over Tailscale, so it works on cellular too.
**Base URL: `http://<pi-tailscale-ip>:8080`**

---

## What the commands understand

The grammar is fixed (no AI, nothing leaves the Pi). It understands:

| You say | What happens |
|---|---|
| "this pack had eleven" · "there were 11 in the pack" | Opens the oldest unopened pack, sets the count, divides the pack price per tender |
| "ate three tenders" · "I had four chicken tenders" · "log 2 eggs" | Decrements that item, oldest batch first |
| "we're out of olive oil" · "out of eggs" | Marks that staple **out** → it lands on the shopping list |
| "getting low on flour" · "almost out of ketchup" | Marks that staple **low** |

Numbers work as words or digits, including "twenty one". If it doesn't
understand, **it moves nothing** and says so — it will not guess.

It also protects you from the obvious mistakes: it won't decrement a pack that
hasn't been counted yet, won't treat a counted item as a staple, and won't pick
a different food when it mishears.

---

## Shortcut 1 — the all-purpose one (start here)

This single Shortcut handles all three commands, because it just passes your
words through. Build this one first; the other two are only shortcuts *to* it.

1. Open **Shortcuts** → **+** → rename it **Pantry**
2. Add action **Dictate Text**
3. Add action **Get Contents of URL**
   - URL: `http://<pi-tailscale-ip>:8080/api/voice`
   - Method: **POST**
   - Request Body: **JSON**
   - Add field: `text` (Text) → value: the **Dictated Text** variable
4. Add action **Get Dictionary Value** → Key: `spoken`
5. Add action **Speak Text** → the **Dictionary Value** variable
6. Done. Say: **"Hey Siri, Pantry"** → it listens → you talk → it reads the result back.

That's the one that matters. Everything below is convenience.

---

## Shortcut 2 — "Count the pack"

Skips a step when you're standing over a cooked pack of tenders.

1. New Shortcut named **Count the pack**
2. **Ask for Input** → Number → prompt "How many?"
3. **Text** action: `this pack had [Provided Input]`
4. **Get Contents of URL** → same as above, POST JSON, `text` = that Text
5. **Get Dictionary Value** `spoken` → **Speak Text**

"Hey Siri, count the pack" → "How many?" → "Eleven" → *"Got it — 11 tenders of
Tyson Chicken Tenders, about 1.20 each."*

---

## Shortcut 3 — "Scan food"

Real camera barcode scanning, which the web page can't do on iPhone.

1. New Shortcut named **Scan food**
2. Action **Scan QR/Barcode** (opens the camera)
3. Action **Get Contents of URL**
   - URL: `http://<pi-tailscale-ip>:8080/api/pantry/scan`
   - Method: **POST**, Body: **JSON**
   - `barcode` (Text) → the **QR/Barcode** variable
   - `qty` (Number) → `1`
   - `location` (Text) → `pantry`
4. **Get Dictionary Value** `spoken` → **Speak Text**

It looks the code up in Open Food Facts, creates the item with full nutrition if
it's new, and puts one on the shelf. **This is the fast way to do the initial
stock-in walkthrough** — scan, hear it confirm, move to the next box.

To scan several in a row, wrap steps 2–4 in a **Repeat** loop.

---

## Optional: locking it down

The dashboard has no password today and is reachable only on your tailnet, so
the voice endpoint follows the same rule. If you ever want a key anyway:

1. Put any long random string in `config/.env` as `VOICE_TOKEN=…`
2. Restart the service
3. Add a `token` field with the same value to each Shortcut's JSON body

Once `VOICE_TOKEN` is set it is enforced; while it's blank the endpoint is open
on the tailnet like every other endpoint.

---

## Without Siri

The Pantry page has a **Say it instead** card with a mic button and a text box —
same grammar, same replies. Handy at the laptop, or if a Shortcut misbehaves and
you want to check whether the problem is the phone or the pantry.
