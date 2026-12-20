// SQLite schema for the five shapes. Reference ranges live on readings, never
// hardcoded on definitions (BUILD_SPEC §2.2).
export const SCHEMA = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS definitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  default_low REAL, default_high REAL,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  definition_id INTEGER NOT NULL REFERENCES definitions(id),
  event_id INTEGER REFERENCES events(id),
  value REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  measured_at TEXT NOT NULL,
  ref_low REAL, ref_high REAL, ref_source TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_readings_def ON readings(definition_id);
CREATE INDEX IF NOT EXISTS idx_readings_event ON readings(event_id);

CREATE TABLE IF NOT EXISTS durations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('med','supplement')),
  dose TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS targets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('body','lab','habit')),
  definition_id INTEGER REFERENCES definitions(id),
  label TEXT NOT NULL,
  target_value REAL,
  direction TEXT NOT NULL,
  range_low REAL, range_high REAL,
  start_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Progress photos (beginning + milestones). Image bytes are stored in-DB so they
-- ride along with the nightly DB->OneDrive backup. taken_at is YYYY-MM-DD.
CREATE TABLE IF NOT EXISTS photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  taken_at TEXT NOT NULL,
  mime TEXT NOT NULL DEFAULT 'image/jpeg',
  bytes BLOB NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_photos_taken ON photos(taken_at);

-- Home blood-pressure log. Each reading is one cuff measurement, tagged morning/
-- evening; the dashboard shows a rolling 7-day average (how clinicians read home BP).
CREATE TABLE IF NOT EXISTS bp_readings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  measured_at TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT 'am' CHECK (period IN ('am','pm')),
  systolic INTEGER NOT NULL,
  diastolic INTEGER NOT NULL,
  pulse INTEGER,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bp_measured ON bp_readings(measured_at);
`;
