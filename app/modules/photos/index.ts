// Progress photos (BUILD_SPEC: weight-journey milestones). Image bytes live in
// the DB so the existing nightly DB->OneDrive backup carries them automatically.
// The frontend downscales before upload to keep the DB small.
import { type DB } from "../../shared/db.ts";
import { todayLocal } from "../../shared/dates.ts";

export interface PhotoMeta { id: number; name: string; taken_at: string; mime: string; created_at: string }
export interface PhotoBytes { mime: string; bytes: Uint8Array }
export interface NewPhoto { name: string; taken_at?: string; dataUrl: string }

const today = () => todayLocal();

// Parse a "data:<mime>;base64,<payload>" string into {mime, bytes}. Returns null
// if it isn't a base64 image data URL.
export function parseDataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(dataUrl ?? "");
  if (!m) return null;
  const mime = m[1];
  if (!mime.startsWith("image/")) return null;
  try {
    return { mime, bytes: new Uint8Array(Buffer.from(m[2], "base64")) };
  } catch { return null; }
}

// Store a photo. Throws on a malformed/oversized payload.
export function addPhoto(db: DB, p: NewPhoto, maxBytes = 12 * 1024 * 1024): number {
  const parsed = parseDataUrl(p.dataUrl);
  if (!parsed) throw new Error("not a valid base64 image data URL");
  if (parsed.bytes.length > maxBytes) throw new Error("image too large");
  const name = (p.name ?? "").trim() || `Photo ${p.taken_at ?? today()}`;
  const r = db.prepare(
    `INSERT INTO photos (name, taken_at, mime, bytes) VALUES (?,?,?,?)`
  ).run(name, p.taken_at || today(), parsed.mime, parsed.bytes);
  return Number(r.lastInsertRowid);
}

// List metadata only (never the bytes) — newest milestone first.
export function listPhotos(db: DB): PhotoMeta[] {
  return db.prepare(
    `SELECT id, name, taken_at, mime, created_at FROM photos ORDER BY taken_at DESC, id DESC`
  ).all() as unknown as PhotoMeta[];
}

// Bytes for one photo (for serving the image), or null if missing.
export function getPhoto(db: DB, id: number): PhotoBytes | null {
  const row = db.prepare(`SELECT mime, bytes FROM photos WHERE id=?`).get(id) as
    { mime: string; bytes: Uint8Array } | undefined;
  return row ? { mime: row.mime, bytes: row.bytes } : null;
}

export function deletePhoto(db: DB, id: number): void {
  db.prepare(`DELETE FROM photos WHERE id=?`).run(id);
}
