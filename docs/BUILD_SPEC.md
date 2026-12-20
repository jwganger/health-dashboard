# Health Dashboard — Build Handoff Spec

**Purpose of this file.** This is the complete, authoritative specification for
building a personal health dashboard. It is written to be handed to a Cowork
instance (with subagents) that will execute the build. It is also written to be
reused: the same spec builds the owner's system first, then the owner's wife's
system second, from this identical source. Nothing critical lives outside this
file — no decisions are stranded in chat history.

**How to read it.** Sections 0–2 are foundational and constrain everything.
Sections 3–7 are the data/feature modules. Section 8 is the file structure.
Section 9 is the reuse plan. Section 10 is parked work. Build in the order given
in Section 8.4.

---

## 0. Working Agreement (read first — non-negotiable)

A prior automation build failed because work was marked "done" without
verification, subagents were overridden, and files drifted/went missing. This
build is structured to make that impossible. The rules:

1. **Nothing is marked done without a passing test the user can see run.** Code
   either runs or throws; a test either passes or fails; a row is in the database
   or it isn't. Use that ground truth at every step.
2. **Build in small, independently verifiable slices.** One working piece at a
   time, confirmed before the next. No large untested tangles.
3. **The orchestrator coordinates; it does not take over subagent work.** Each
   subagent's output is verified against ground truth, not assumed.
4. **Every piece must survive being rebuilt from the files alone.** If a step
   can't be reproduced from this repo + this spec, it isn't finished.
5. **The first deliverable is the setup guide (Section 1.4), not application
   code.** The user stands up a reachable Pi first; code lands on it only after.

---

## 1. Architecture (LOCKED)

### 1.1 Host
- Raspberry Pi 5 (8GB RAM), always powered on, on a shelf. It is the brain: runs
  the app(s), holds the live database, serves the dashboards.

### 1.2 Storage & data flow
- Live data on the Pi's own SSD (not a microSD card). The app fully controls this
  storage.
- The live database NEVER runs out of a synced/cloud folder. This prevents
  corruption. OneDrive only ever sees finished copies.

### 1.3 Backup, remote access, multi-user
- **Backup:** scheduled nightly push of finished database copies to OneDrive.
  These backups double as the restore/rebuild artifacts. (Encryption approach for
  backups = build-time decision; backups must be restorable on a fresh machine.)
- **Remote reach:** Tailscale — private encrypted mesh so the iPhone reaches the
  Pi from anywhere, not just home Wi-Fi, with nothing exposed to the public
  internet. Accepted tradeoff: the Pi must be awake to answer.
- **Multi-dashboard:** two separate copies of the app on the one Pi — owner's and
  wife's — each with its own database, fully walled off. (Not a multi-tenant app;
  two installs of the same self-contained thing.)

### 1.4 Who does what
- **Agents do:** all application code, DB schema, the OneDrive backup script,
  Tailscale config steps, tests, AND the human-facing + AI-facing setup/rebuild
  guide.
- **User does (physical, one-time):** buy Pi 5 (8GB) + case + power supply + SSD;
  flash OS + first boot; plug into power/router; install Tailscale + sign in; sign
  into OneDrive on the Pi.
- **Order:** user completes hardware setup → confirms a reachable Pi on the
  network → THEN code is deployed. The setup guide is the bridge and is the first
  agent deliverable.

---

## 2. Stack & Data Model (LOCKED)

### 2.1 Stack
- **TypeScript end-to-end** (one language, backend + frontend). Chosen to minimize
  cross-language seams where agent-built code drifts over many edits.
- **SQLite** — single self-contained database file. Trivial to back up, copy, and
  rebuild. Sufficient for 1–2 users.
- **Web frontend** opened in a browser on PC and iPhone (reaches the Pi over
  Tailscale).
- **Tests are ground truth.** The user guides at the architecture level and does
  not read code; correctness is proven by tests, not inspection.

### 2.2 Data model — five core shapes
Almost everything reduces to: a measurement, of a known type, with a value + unit,
at a point in time, for a person. Every later section feeds these without new
structure.

- **DEFINITION** — what a thing IS (e.g. "LDL cholesterol", its unit, a default
  range). Set once; rarely changes.
- **READING** — the bulk of all data. One value + unit + timestamp, pointing to
  its DEFINITION and (optionally) an EVENT.
- **EVENT** — an occurrence that groups many readings (a blood draw, a meal, a
  doctor visit). Has a date + source.
- **DURATION** — things with a span, not a moment (medications, supplements: dose
  + start + optional end).
- **TARGET** — a number being aimed at + direction, measured against readings
  (goals).

**Critical rule:** the reference range lives on the READING/EVENT, not hardcoded
on the DEFINITION — ranges vary by lab/age/sex, and a lab changing its range must
never corrupt historical data.

---

## 3. Bloodwork (LOCKED)
- **Cadence:** every other month, results uploaded.
- **Entry path:** manual panel entry first — pick a date, run down the user's
  usual markers entering values. System remembers usual markers so each draw is
  ~10 minutes, ~6×/year.
- **Seeding:** ship standard panels pre-loaded as DEFINITIONs (lipid, metabolic,
  CBC, etc.); user adds anything unusual.
- **PDF extraction = LATER** optional enhancement, never a dependency (lab PDFs
  are inconsistent; unreliable parsing is exactly the failure class to avoid in
  the foundation).
- **Maps to model:** a draw = EVENT; each marker = READING; range stored
  per-reading.

---

## 4. Wearable (LOCKED)
- **Device:** Garmin Forerunner 165 (unisex, one size; pick any color). Chosen for
  OPEN data access, not features. Garmin Health API covers the full Connect
  ecosystem regardless of model, with no recurring subscription.
- Replaces Apple Watch specifically because Apple Health data is hard to extract
  automatically; Garmin's is not.
- **Capture EVERYTHING the watch offers** — raw metrics (HR, HRV, steps, sleep +
  stages, respiration, stress, SpO2, calories, activities) AND Garmin's computed
  scores (Body Battery, Sleep Score, stress score). All exposed by the API.
- **Capture-all, display-selectively:** ingest everything (never choose to lack
  data); decide prominence in the display section.
- **Sync:** automated pull into the Pi. Two possible routes — Garmin Health API
  partner program (approval can take weeks) OR a Garmin Connect MCP/local-credential
  route. Decide at build time; either feeds the same model.
- **Maps to model:** each metric = a DEFINITION with READINGs. No new structure.

---

## 5. Nutrition (LOCKED) — largest section

### 5.1 Tracking & food data
- Food logging built into the dashboard (no external app dependency; drops the
  MyFitnessPal/integration-fragility problem).
- Food databases (both free, no licensing fee): USDA FoodData Central (generic
  foods) + Open Food Facts (branded/barcode). Used together.
- A meal = EVENT; each food = item under it.

### 5.2 Recipes
- User-created recipes are first-class: list ingredients → nutrition pulled from
  the DBs → recipe inherits computed total → reusable as a one-tap log item and in
  the planner.
- Recipe library is the durable backbone (offline, free, vetted). On-demand AI
  generation feeds the library over time (saves liked recipes in). Library is
  load-bearing; generation enriches but never blocks.

### 5.3 Meal planner — suggestion structure
- Builds a full week at once, delivered on a set day (≈Sunday), with a
  consolidated grocery list so the user shops once.
- Three meals/day, owner only.
- **Breakfast on autopilot** — a few rotating options.
- **Lunch & dinner** built around batch-cooked chicken tenders or pork chops
  (cooked ~2×/week, each batch spun into several varied meals across approved
  cuisines — variety from preparation/sides, not from buying different proteins).
  Think "cook days" + "assembly days."
- Planned leftovers are fine and fill slots.
- **Low waste / low cost is a core optimization:** if a pack is bought, the plan
  must already consume all of it. Deliberately low meal variance. Dial setting:
  minimize waste even if meals repeat.
- Each suggested meal = name + quick ingredients.
- **Single-meal rejection:** reject one meal → re-suggest only that slot, never
  the whole plan.
- **Permanent block:** block a meal OR an ingredient forever (ingredient block
  removes every meal containing it). Blocklist = small table checked before any
  suggestion. Support both "absolute" and "not as a noticeable component" block
  types (e.g. cooked-into-sauce vs. visible).

### 5.4 Health-data link
- **Targets in:** daily calorie + protein targets (derived from weight, goal,
  activity) feed the planner so the week adds up to the goal.
- **Labs steer:** plan adapts to bloodwork (e.g. LDL up → leaner cuts, less heavy
  cheese; low vitamin D → helpful foods; high sodium → tighter salt).
- **Mode: adjust AND explain** — tells the user why it steered ("leaning
  lean-protein because your LDL came up"). User stays the decision-maker.
- **Boundary:** steers food choices; never prescribes doses or plays doctor.
  Out-of-range markers → general guidance + "see your physician."

### 5.5 Food & cuisine profile (owner) — drives all suggestions
**Proteins:** pork, chicken/poultry, eggs = yes. Beef, fish/seafood = no.
**Dairy:** yes incl. limited yogurt; no yogurt-based meals or snacks.
**Grains/starches:** bread, rice, pasta, potatoes = yes. Sweet potatoes = no.
**Beans:** black, green, lima, refried = yes. Chickpeas, lentils = small amounts
in dishes. Pinto, kidney = no.
**Nuts:** almonds, peanuts/peanut butter, cashews = yes. Walnuts, pecans,
pistachios = no.
**Vegetables:** broccoli, cauliflower, carrots, spinach, lettuce/greens, tomatoes,
onions, garlic, bell peppers, green peas, corn = yes. Celery = in dishes only.
Mushrooms, zucchini/squash, sweet potatoes, asparagus, cucumber, cabbage, Brussels
sprouts = no.
**Fruit:** strawberries, oranges/citrus, grapes, melon, pineapple, peaches = yes.
Bananas = small amounts (banana-oat cookies = yes). Apples, blueberries, pears = no.
**Cuisines:** Mexican, Italian, Chinese/Chinese-American, Japanese,
Greek/Mediterranean, American comfort food = yes. Indian, Thai = light only (mild).
No disliked cuisines.
**Spice:** case by case / generally mild.
**Allergies:** none.

Wife's profile is collected separately at her build time (see Section 9). **Do
NOT reuse the owner's profile for her.**

---

## 6. Meds/Supplements & Goals (LOCKED)

### 6.1 Meds & supplements
- Add what's taken now; add more anytime (just new DURATION entries — no rebuild).
- Capture: name, dose, start date, optional end date.
- **Active vs. stopped status** — stopped items keep the historical record
  (visible against past labs) but drop off the current list. Never hard-delete.
- Supplements feed the planner (don't push foods for something already
  supplemented).
- May surface general "ask your doctor about this combination" notes; no verdicts.

### 6.2 Supplement suggestion feature
- **Triggered by labs.** Anchored on NIH Office of Dietary Supplements — fact
  sheets for "what helps + typical amounts + interactions"; their Dietary
  Supplement Label Database (DSLD) available if structured data is wanted. All
  public/free.
- **Specificity allowed:** exact compound + form (e.g. D3 not D2; magnesium
  glycinate not oxide), typical dose range from NIH, and quality markers
  (third-party tested, USP-verified).
- **Specificity NOT allowed:** an exact personal dose, or a specific brand to buy.
  Those depend on full clinical picture and product-quality judgment outside the
  system's scope.
- Carries source + "confirm with your doctor" framing on every suggestion (NIH's
  own stance). **This is the most sensitive feature — keep framing visible, not
  buried.**
- **Loop:** suggest → user starts it → logs in meds → next draw shows whether it
  worked. All on one timeline.

### 6.3 Goals & targets
- A TARGET = number + direction, measured against real readings.
- **Kinds:** body (goal weight vs. weigh-ins), lab (move a marker into/within
  range vs. draws), habit (calories/protein/steps vs. planner + watch).
- **Display = gap + trajectory** (not just current value; show the slope toward
  goal).
- **Quit-smoking date: 2026-07-02.** Tracked as a "days since" milestone among the
  other goals — present, not the centerpiece. Starts counting on the date.

---

## 7. Genome (PARKED — future module)
- Deliberately last: most expensive, slowest to obtain, largest/weirdest data,
  least essential. System runs fully without it.
- User is undecided on product tier ("something in the middle" — between consumer
  SNP testing and full-genome). Do not spec interpretation now — format depends on
  the product chosen.
- Reserve a known module slot: "genome interpretation layer, format TBD, add when
  data arrives."
- Two future sessions: (a) a short "help me pick the product" conversation before
  purchase; (b) a build session against the real file once obtained.
- Boundary applies hard here: interpretation overclaiming is the central risk of
  consumer genetics; surface only well-established, sourced associations, never
  deterministic health verdicts.

---

## 8. File Structure (TIGHT — reuse-first)
The structure separates the reusable system (identical for both people) from
per-person data + config (never shared). This is what makes "build mine, then my
wife's" a copy operation, not a rebuild.

### 8.1 Top-level layout
```
health-dashboard/
├── README.md                  # what this is; points to /docs
├── docs/
│   ├── BUILD_SPEC.md          # this file (the authoritative spec)
│   ├── SETUP_GUIDE.md         # human steps: Pi, SSD, Tailscale, OneDrive (first deliverable)
│   ├── REBUILD_GUIDE.md       # AI-readable: how a fresh Cowork stands this up from scratch
│   └── DECISIONS.md           # one-line log of every locked decision + date
├── app/                       # THE REUSABLE SYSTEM — identical for every person
│   ├── backend/               # TypeScript API (talks to SQLite, serves frontend)
│   ├── frontend/              # TypeScript web UI (PC + iPhone)
│   ├── shared/                # shared TS types/contracts used by both
│   └── modules/               # feature modules, each self-contained + independently testable
│       ├── bloodwork/
│       ├── wearable/
│       ├── nutrition/         # logging, recipes, planner, food-DB adapters
│       ├── meds-supplements/
│       ├── goals/
│       └── genome/            # placeholder/stub — parked module
├── data/                      # PER-PERSON — never copied between people
│   ├── live/                  # the working SQLite file lives HERE (Pi SSD, app-controlled)
│   └── seed/                  # standard panel definitions, etc. (shared seeds OK)
├── config/                    # PER-PERSON config
│   ├── profile.example.json   # template: food/cuisine profile, targets, quit-date
│   └── .env.example           # template: paths, OneDrive target, Tailscale, API creds
├── scripts/
│   ├── setup.sh               # stand up an install on a fresh Pi (one command goal)
│   ├── backup.sh              # nightly: push finished DB copy to OneDrive
│   └── restore.sh             # rebuild live DB from a OneDrive backup
└── tests/                     # tests mirror /app/modules; ground truth for "done"
```

### 8.2 The reuse boundary (the important part)
- `/app`, `/scripts`, `/docs`, `/tests` are 100% reusable — copied verbatim to
  build a second person.
- `/data/live` and `/config` are per-person — each install starts with an empty
  live DB and its own profile/.env.
- A second install = copy the repo → fresh empty `/data/live` → fill in that
  person's `/config` from the templates → run `setup.sh`.

### 8.3 Two installs on one Pi
- Two complete copies of the above tree (e.g. `/srv/health-owner/` and
  `/srv/health-wife/`), each with its own DB, its own config, its own
  Tailscale-reachable port. Fully walled off. Same `/app` source in both.

### 8.4 Build sequence (slices, each gated by a passing test)
1. SETUP_GUIDE.md + confirm a reachable Pi (user does hardware). **Gate:** Pi
   reachable over Tailscale.
2. Skeleton: repo structure, empty SQLite, backend serves an empty frontend.
   **Gate:** page loads on PC + iPhone.
3. Data model: the five shapes + per-reading ranges. **Gate:** can insert/read
   each shape via tests.
4. Bloodwork module (manual entry + seeded panels). **Gate:** log a draw, see
   markers persisted.
5. Backup + restore (`backup.sh`/`restore.sh` to OneDrive). **Gate:** restore an
   empty-then-populated DB on a fresh path.
6. Wearable module (Garmin pull). **Gate:** a real day's metrics land in the DB
   automatically.
7. Nutrition (logging → recipes → planner → health-link), in that sub-order.
   **Gate per sub-piece.**
8. Meds/supplements + suggestions. **Gate:** add/stop a med; a low marker yields a
   sourced suggestion.
9. Goals/targets + quit-date. **Gate:** a target shows gap + trajectory.
10. Genome: leave stub only.
11. Second install (wife): prove the reuse path end-to-end on her machine/profile.

---

## 9. Building the Wife's System (reuse plan)
1. Copy the repo (`/app`, `/scripts`, `/docs`, `/tests` unchanged).
2. Create a fresh empty `/data/live` (her data starts empty — she builds her own
   history).
3. Fill `/config/profile.json` and `/config/.env` from the templates with HER
   details. Collect her food/cuisine profile in a fresh session — do not reuse
   Section 5.5.
4. Run `scripts/setup.sh`; bring up as a second walled-off install on the same Pi
   (Section 8.3) or her own machine.
5. Verify against the same test suite. Same system, separate data.

---

## 10. Parked / Later (not in core build)
- Structured workout logging (lifts: weight/sets/reps) — optional module, add only
  if resistance training enters the picture. Cardio is already covered by the
  watch.
- Bloodwork PDF extraction — later enhancement; manual entry is the foundation.
- Genome interpretation — parked (Section 7).
- **Open build-time decisions:** backup encryption method; Garmin sync route
  (partner API vs. MCP/local-credential); exact frontend approach within
  TypeScript.

---

*End of spec. If anything here is ambiguous, prefer the smallest verifiable slice
and confirm with a test before proceeding. Do not mark work done without a test
the user can see pass.*
