# Health Dashboard

A self-hosted personal health dashboard that brings bloodwork, wearable data, nutrition and meal planning, medications, goals, and the household pantry into one place. It runs on a Raspberry Pi 5 at home and is reached privately from a PC or iPhone over Tailscale.

This is a portfolio copy. Personal health data, account credentials, and backups are intentionally left out (see [Privacy](#privacy)).

## Screenshots

All screenshots use made-up sample data, not real health records.

![Daily Vitals dashboard](docs/screenshots/01-daily-vitals-dashboard.png)

*The Daily Vitals dashboard: today's calories, steps, protein, sleep, Body Battery, food log, and what needs attention.*

![Bloodwork](docs/screenshots/02-bloodwork.png)

*Bloodwork: recent lab draws and each marker compared with its reference range and the previous draw.*

![Nutrition diary and meal plan](docs/screenshots/03-nutrition-diary-meal-plan.png)

*Nutrition: the food diary, the weekly calorie budget, and the weekly meal plan.*

![Trends and charts](docs/screenshots/04-trends-charts.png)

*Trends: the weekly check-in and charts for weight, steps, calories, resting heart rate, and body composition.*

<img src="docs/screenshots/05-daily-vitals-phone.png" alt="Daily Vitals dashboard on a phone" width="320">

*The Daily Vitals dashboard on a phone-width screen.*

## Features

- **Bloodwork.** Log lab panels, track each marker's history against its reference range, and see calculated markers such as TG/HDL, non-HDL cholesterol, the AST/ALT ratio, and the FIB-4 liver score. The app also suggests which tests to add next.
- **Wearables and body composition.** A small Python script on the Pi pulls steps, resting heart rate, sleep, stress, Body Battery, and other metrics from Garmin Connect about every 20 minutes during the day. It also pulls body composition from a Garmin Index S2 scale.
- **Weight, blood pressure, and trends.** Weight tracking with goal progress, blood pressure logging with AM/PM tagging and 7-day averages, trend charts, progress photos, and a weight projection based on the Hall/NIH dynamic model.
- **Nutrition and meal planning.** A food diary with calories and macros, food search through USDA FoodData Central and Open Food Facts, barcode lookup, a weekly meal planner built around personal food preferences, and a recipe feed from Spoonacular filtered to daily targets.
- **Pantry and Walmart orders.** A household food inventory that tracks purchase batches, costs, and waste, and builds a shopping list. Walmart order-confirmation emails are read over IMAP, parsed, and held on an approval screen before anything is added to the pantry. Siri Shortcuts on the iPhone can log pantry changes by voice through a fixed command grammar.
- **Meds and supplements.** A medication and supplement log with history, plus lab-triggered supplement suggestions.
- **Goals and habits.** Goal tracking against readings, a smoke-free tracker that can be paused without losing past quit history, and a home exercise routine with week-by-week progression.
- **Coach and guidance.** A guidance layer reads the current lab picture and gives daily direction, flags drift, and recommends interventions from a curated library with cited sources and star ratings. It shows contraindicated items with the reason instead of hiding them, escalates critical lab values, and tracks experiments from start to verdict. Routine notifications are capped at two a day and can be delivered through ntfy.
- **Doctor summary.** A printable summary page for a doctor visit.
- **Second install.** The same code can run a separate install for another person, with its own config and database. See [docs/WIFE_INSTALL.md](docs/WIFE_INSTALL.md).

## Architecture

- **Host:** Raspberry Pi 5, running as an always-on systemd service.
- **Remote access:** Tailscale only. The dashboard is not exposed to the public internet.
- **Stack:** Node 22 and TypeScript (ES modules), Node's built-in `node:sqlite` for storage, and the built-in `node:http` server. The frontend is a single HTML file with vanilla JavaScript, so there is no frontend framework or build step. The Garmin and Walmart pull scripts are Python.
- **Modules:** the backend lives in `app/backend`, shared data-model code in `app/shared`, and each feature in its own folder under `app/modules` (19 modules, one of them a reserved stub), most with their own tests.
- **Configuration:** per-person settings live in `config/`, built from the `.example` templates. Secrets stay in a local `.env` file that is never committed.
- **Deploy and update:** PowerShell and shell scripts copy code to the Pi and restart the service. An optional auto-deploy watcher on the laptop can do this when the synced folder changes.

## Backups

The live database stays on the Pi's SSD. A nightly cron job on the Pi makes a snapshot of the database. A scheduled Windows task on the laptop then pulls those snapshots into a OneDrive folder, which syncs them to the cloud. That keeps copies on the Pi, on the laptop, and in OneDrive. A restore script rebuilds the database from a snapshot. No backup files are included in this repository.

## How it was built

The owner designed the system together with a chatbot, talking through what he wanted and the best way for it to be handled. The code and documentation were then written with Cowork, an AI assistant, from those decisions. The owner reviewed each step and tested it in real use. The specs, decision log, and build guides in `docs/` record how the design evolved.

## Testing

The project has 332 automated tests across 89 suites, written with Node's built-in test runner. They cover the data model, the API, and every feature module. The project's own rule is that nothing counts as done without a passing test.

```bash
npm install
npm test
npm run dev   # start the dashboard locally
```

Node 22 or newer is required because the app uses `node:sqlite`.

## Project layout

| Path | Contents |
|---|---|
| `app/backend` | HTTP server and API routes |
| `app/frontend` | Single-page web UI |
| `app/modules` | Feature modules (bloodwork, nutrition, pantry, guidance, and others) |
| `app/shared` | Database, schema, dates, backup helpers |
| `config` | Example configuration templates |
| `data` | Placeholders for the live database and seed data (empty here) |
| `scripts` | Setup, deploy, backup, restore, Garmin, and Walmart scripts |
| `tests` | Test suite, mirroring the module layout |
| `docs` | Specs, setup and deploy guides, decision log, and build notes |

Start with [docs/BUILD_SPEC.md](docs/BUILD_SPEC.md) for the full specification, [docs/AS_BUILT.md](docs/AS_BUILT.md) for what was actually deployed, and [docs/STATUS.md](docs/STATUS.md) for the original project overview.

## Privacy

- Personal health data, the live database, and all backups are excluded from this repository.
- Real lab results, weights, and other personal health values that appeared in tests and docs have been replaced with made-up sample values. Tests were adjusted to match and still pass.
- Names, email addresses, network addresses, and device paths have been replaced with placeholders such as `<pi-lan-ip>` and `piuser`.
- API keys and passwords were never stored in this folder. They belong in a local `config/.env` file, which is git-ignored.

## License

No license is included. All rights are reserved by the owner unless a license is added.
