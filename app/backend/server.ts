// Entry point. Opens the live SQLite DB on the Pi SSD (DATA_DIR/DB_FILE) and
// serves on PORT, reachable over Tailscale. Applies per-person starter data
// (config/starter.json) once. Run: npm run dev (tsx).
import { existsSync, readFileSync } from "node:fs";
import { openDb } from "../shared/db.ts";
import { createServer, bootstrap } from "./app.ts";
import type { StarterData } from "../shared/starter.ts";
import { profileFromConfig, type Profile } from "../modules/nutrition/profile.ts";

const DATA_DIR = process.env.DATA_DIR ?? "./data/live";
const DB_FILE = process.env.DB_FILE ?? "health.db";
const PORT = Number(process.env.PORT ?? 8080);
const STARTER_FILE = process.env.STARTER_FILE ?? "config/starter.json";
const PROFILE_FILE = process.env.PROFILE_FILE ?? "config/profile.json";

let starter: StarterData | undefined;
try { if (existsSync(STARTER_FILE)) starter = JSON.parse(readFileSync(STARTER_FILE, "utf8")); } catch { /* ignore */ }

// Per-person planner profile. Absent (e.g. the owner's Pi) → planner uses the
// OWNER_PROFILE fallback. Present (e.g. the wife's install) → planner uses hers.
let activeProfile: Profile | null = null;
try { if (existsSync(PROFILE_FILE)) activeProfile = profileFromConfig(JSON.parse(readFileSync(PROFILE_FILE, "utf8"))); } catch { /* ignore */ }

const db = openDb(`${DATA_DIR}/${DB_FILE}`);
bootstrap(db, starter, activeProfile);
createServer(db).listen(PORT, () => console.log(`Health Dashboard on http://0.0.0.0:${PORT}`));
