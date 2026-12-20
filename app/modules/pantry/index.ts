// Household food inventory (docs/PANTRY_SPEC.md).
//
// Design notes worth knowing before you edit:
//  - The pantry is HOUSEHOLD-shared and multi-user; health data is per-person.
//    Every item and every transaction carries a `person` (SPEC §1.13).
//  - Two tiers (SPEC §1.1): `counted` items carry real quantities in lots;
//    `staple` items carry only have/low/out and are never auto-decremented.
//  - Quantity lives on LOTS, not on items, so a purchase batch keeps its own
//    cost and a sealed pack can be opened independently (SPEC §2.2).
//  - `pack_based` items (chicken tenders) arrive sealed with unknown count;
//    the count is entered once at open time and the pack price is divided by it
//    (SPEC §1.2).
//  - Consumption is EXPLICIT, never inferred (SPEC §1.7).
//  - pantry_txn is append-only. The inventory is the sum of its transactions;
//    lot.qty is a maintained cache of that sum for cheap reads.
import { type DB } from "../../shared/db.ts";
import { todayLocal } from "../../shared/dates.ts";

export const DEFAULT_PERSON = "owner";
export type Tier = "counted" | "staple";
export type StapleState = "have" | "low" | "out";
export type Location = "pantry" | "fridge" | "freezer" | "other";
export type TxnKind = "acquire" | "consume" | "discard" | "adjust" | "open";
export type Source = "walmart" | "scan" | "manual";

const n = (v: number | bigint) => Number(v);
const today = () => todayLocal();
const r2 = (x: number) => Math.round(x * 100) / 100;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

export function initPantry(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pantry_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      brand TEXT,
      barcode TEXT UNIQUE,
      tier TEXT NOT NULL DEFAULT 'counted' CHECK(tier IN ('counted','staple')),
      unit TEXT NOT NULL DEFAULT 'each',
      location TEXT NOT NULL DEFAULT 'pantry' CHECK(location IN ('pantry','fridge','freezer','other')),
      category TEXT NOT NULL DEFAULT 'other',
      pack_based INTEGER NOT NULL DEFAULT 0,
      staple_state TEXT NOT NULL DEFAULT 'have' CHECK(staple_state IN ('have','low','out')),
      est_unit_cost REAL NOT NULL DEFAULT 0,
      kcal REAL DEFAULT 0, protein_g REAL DEFAULT 0, carbs_g REAL DEFAULT 0,
      fat_g REAL DEFAULT 0, fiber_g REAL DEFAULT 0, sugar_g REAL DEFAULT 0, sodium_mg REAL DEFAULT 0,
      added_by TEXT NOT NULL DEFAULT '${DEFAULT_PERSON}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS idx_pantry_items_name ON pantry_items(name);

    CREATE TABLE IF NOT EXISTS pantry_lots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES pantry_items(id),
      qty REAL,
      qty_initial REAL,
      unit_cost REAL NOT NULL DEFAULT 0,
      pack_cost REAL NOT NULL DEFAULT 0,
      opened INTEGER NOT NULL DEFAULT 1,
      source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('walmart','scan','manual')),
      acquired_at TEXT NOT NULL,
      added_by TEXT NOT NULL DEFAULT '${DEFAULT_PERSON}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS idx_pantry_lots_item ON pantry_lots(item_id);

    CREATE TABLE IF NOT EXISTS pantry_txn (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lot_id INTEGER REFERENCES pantry_lots(id),
      item_id INTEGER NOT NULL REFERENCES pantry_items(id),
      kind TEXT NOT NULL CHECK(kind IN ('acquire','consume','discard','adjust','open')),
      qty REAL NOT NULL DEFAULT 0,
      value REAL NOT NULL DEFAULT 0,
      meal_event_id INTEGER,
      reason TEXT,
      person TEXT NOT NULL DEFAULT '${DEFAULT_PERSON}',
      occurred_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE INDEX IF NOT EXISTS idx_pantry_txn_item ON pantry_txn(item_id);
    CREATE INDEX IF NOT EXISTS idx_pantry_txn_meal ON pantry_txn(meal_event_id);
    CREATE INDEX IF NOT EXISTS idx_pantry_txn_kind ON pantry_txn(kind, occurred_at);

    CREATE TABLE IF NOT EXISTS pantry_pending_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL DEFAULT 'walmart',
      order_ref TEXT,
      ordered_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','dismissed')),
      raw TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')));

    CREATE TABLE IF NOT EXISTS pantry_pending_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES pantry_pending_orders(id),
      raw_name TEXT NOT NULL,
      qty REAL NOT NULL DEFAULT 1,
      unit_price REAL NOT NULL DEFAULT 0,
      matched_item_id INTEGER REFERENCES pantry_items(id),
      is_food INTEGER NOT NULL DEFAULT 1,
      accepted INTEGER NOT NULL DEFAULT 1);
    CREATE INDEX IF NOT EXISTS idx_pantry_lines_order ON pantry_pending_lines(order_id);
  `);
}

/* ------------------------------------------------------------------ items -- */

export interface ItemInput {
  name: string; brand?: string | null; barcode?: string | null;
  tier?: Tier; unit?: string; location?: Location; category?: string;
  pack_based?: boolean; est_unit_cost?: number;
  kcal?: number; protein_g?: number; carbs_g?: number; fat_g?: number;
  fiber_g?: number; sugar_g?: number; sodium_mg?: number;
  person?: string;
}
export interface PantryItem {
  id: number; name: string; brand: string | null; barcode: string | null;
  tier: Tier; unit: string; location: Location; category: string;
  pack_based: number; staple_state: StapleState; est_unit_cost: number;
  kcal: number; protein_g: number; carbs_g: number; fat_g: number;
  fiber_g: number; sugar_g: number; sodium_mg: number;
  added_by: string; created_at: string;
}

// Creates the item, or returns the existing one when the barcode already
// exists (scanning the same product twice must not create a duplicate).
export function upsertItem(db: DB, x: ItemInput): number {
  if (x.barcode) {
    const hit = db.prepare(`SELECT id FROM pantry_items WHERE barcode=?`).get(x.barcode) as { id: number } | undefined;
    if (hit) return hit.id;
  }
  const res = db.prepare(
    `INSERT INTO pantry_items
      (name,brand,barcode,tier,unit,location,category,pack_based,est_unit_cost,
       kcal,protein_g,carbs_g,fat_g,fiber_g,sugar_g,sodium_mg,added_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(
    x.name, x.brand ?? null, x.barcode ?? null, x.tier ?? "counted", x.unit ?? "each",
    x.location ?? "pantry", x.category ?? "other", x.pack_based ? 1 : 0, x.est_unit_cost ?? 0,
    x.kcal ?? 0, x.protein_g ?? 0, x.carbs_g ?? 0, x.fat_g ?? 0,
    x.fiber_g ?? 0, x.sugar_g ?? 0, x.sodium_mg ?? 0, x.person ?? DEFAULT_PERSON,
  );
  return n(res.lastInsertRowid);
}

export function getItem(db: DB, id: number): PantryItem | undefined {
  return db.prepare(`SELECT * FROM pantry_items WHERE id=?`).get(id) as PantryItem | undefined;
}
export function findItemByBarcode(db: DB, barcode: string): PantryItem | undefined {
  return db.prepare(`SELECT * FROM pantry_items WHERE barcode=?`).get(barcode) as PantryItem | undefined;
}
export function findItemByName(db: DB, name: string): PantryItem | undefined {
  return db.prepare(`SELECT * FROM pantry_items WHERE lower(name)=lower(?) ORDER BY id LIMIT 1`)
    .get(name) as PantryItem | undefined;
}
export function updateItem(db: DB, id: number, patch: Partial<ItemInput>): void {
  const cols: Record<string, unknown> = {};
  const map: Array<[keyof ItemInput, string]> = [
    ["name", "name"], ["brand", "brand"], ["tier", "tier"], ["unit", "unit"],
    ["location", "location"], ["category", "category"], ["est_unit_cost", "est_unit_cost"],
    ["kcal", "kcal"], ["protein_g", "protein_g"], ["carbs_g", "carbs_g"], ["fat_g", "fat_g"],
    ["fiber_g", "fiber_g"], ["sugar_g", "sugar_g"], ["sodium_mg", "sodium_mg"],
  ];
  for (const [k, col] of map) if (patch[k] !== undefined) cols[col] = patch[k] as unknown;
  if (patch.pack_based !== undefined) cols["pack_based"] = patch.pack_based ? 1 : 0;
  const keys = Object.keys(cols);
  if (!keys.length) return;
  db.prepare(`UPDATE pantry_items SET ${keys.map(k => `${k}=?`).join(",")} WHERE id=?`)
    .run(...keys.map(k => cols[k] as any), id);
}
export function deleteItem(db: DB, id: number): void {
  db.prepare(`DELETE FROM pantry_txn WHERE item_id=?`).run(id);
  db.prepare(`DELETE FROM pantry_lots WHERE item_id=?`).run(id);
  db.prepare(`DELETE FROM pantry_items WHERE id=?`).run(id);
}

/* ------------------------------------------------------------------- lots -- */

export interface Lot {
  id: number; item_id: number; qty: number | null; qty_initial: number | null;
  unit_cost: number; pack_cost: number; opened: number; source: Source;
  acquired_at: string; added_by: string; created_at: string;
}

export interface AcquireInput {
  itemId: number; qty?: number; unitCost?: number; packCost?: number;
  source?: Source; acquiredAt?: string; person?: string;
  /** Sealed pack of unknown count — count is entered later via openPack (SPEC §1.2). */
  sealed?: boolean;
}
export function acquire(db: DB, x: AcquireInput): number {
  const item = getItem(db, x.itemId);
  if (!item) throw new Error(`pantry: no item ${x.itemId}`);
  const at = x.acquiredAt ?? today();
  const sealed = x.sealed ?? (item.pack_based === 1 && x.qty == null);
  const qty = sealed ? null : (x.qty ?? 1);
  const packCost = x.packCost ?? (x.unitCost != null && qty != null ? x.unitCost * qty : 0);
  const unitCost = x.unitCost ?? (qty ? packCost / qty : 0);
  const res = db.prepare(
    `INSERT INTO pantry_lots (item_id,qty,qty_initial,unit_cost,pack_cost,opened,source,acquired_at,added_by)
     VALUES (?,?,?,?,?,?,?,?,?)`
  ).run(x.itemId, qty, qty, sealed ? 0 : unitCost, packCost, sealed ? 0 : 1,
        x.source ?? "manual", at, x.person ?? DEFAULT_PERSON);
  const lotId = n(res.lastInsertRowid);
  txn(db, { lotId, itemId: x.itemId, kind: "acquire", qty: qty ?? 0, value: packCost,
            person: x.person ?? DEFAULT_PERSON, occurredAt: at,
            reason: sealed ? "sealed pack, count unknown" : null });
  // Keep the item's estimated unit cost current for waste + cost-per-meal.
  if (!sealed && unitCost > 0) db.prepare(`UPDATE pantry_items SET est_unit_cost=? WHERE id=?`).run(r3(unitCost), x.itemId);
  return lotId;
}

export function getLot(db: DB, id: number): Lot | undefined {
  return db.prepare(`SELECT * FROM pantry_lots WHERE id=?`).get(id) as Lot | undefined;
}
export function lotsForItem(db: DB, itemId: number): Lot[] {
  return db.prepare(`SELECT * FROM pantry_lots WHERE item_id=? ORDER BY acquired_at, id`)
    .all(itemId) as unknown as Lot[];
}
export function sealedLots(db: DB): Array<Lot & { name: string; unit: string }> {
  return db.prepare(
    `SELECT l.*, i.name, i.unit FROM pantry_lots l JOIN pantry_items i ON i.id=l.item_id
     WHERE l.opened=0 ORDER BY l.acquired_at, l.id`
  ).all() as unknown as Array<Lot & { name: string; unit: string }>;
}

/**
 * "This pack had eleven." Opens a sealed pack-based lot, sets the real count,
 * and divides the pack price across it (SPEC §1.2). Returns the per-unit cost.
 */
export function openPack(db: DB, lotId: number, count: number, person = DEFAULT_PERSON): number {
  const lot = getLot(db, lotId);
  if (!lot) throw new Error(`pantry: no lot ${lotId}`);
  if (lot.opened === 1) throw new Error(`pantry: lot ${lotId} is already open`);
  if (!(count > 0)) throw new Error(`pantry: pack count must be > 0`);
  const unitCost = r3(lot.pack_cost / count);
  db.prepare(`UPDATE pantry_lots SET qty=?, qty_initial=?, unit_cost=?, opened=1 WHERE id=?`)
    .run(count, count, unitCost, lotId);
  db.prepare(`UPDATE pantry_items SET est_unit_cost=? WHERE id=?`).run(unitCost, lot.item_id);
  txn(db, { lotId, itemId: lot.item_id, kind: "open", qty: count, value: lot.pack_cost,
            person, occurredAt: today(), reason: `pack opened: ${count}` });
  return unitCost;
}

/* --------------------------------------------------------------- movement -- */

interface TxnInput {
  lotId?: number | null; itemId: number; kind: TxnKind; qty: number; value: number;
  mealEventId?: number | null; reason?: string | null; person?: string; occurredAt?: string;
}
function txn(db: DB, x: TxnInput): number {
  const res = db.prepare(
    `INSERT INTO pantry_txn (lot_id,item_id,kind,qty,value,meal_event_id,reason,person,occurred_at)
     VALUES (?,?,?,?,?,?,?,?,?)`
  ).run(x.lotId ?? null, x.itemId, x.kind, r3(x.qty), r2(x.value), x.mealEventId ?? null,
        x.reason ?? null, x.person ?? DEFAULT_PERSON, x.occurredAt ?? today());
  return n(res.lastInsertRowid);
}

/** Units on hand = sum of qty across OPENED lots. Sealed packs don't count (SPEC §3.1). */
export function onHand(db: DB, itemId: number): number {
  const row = db.prepare(`SELECT COALESCE(SUM(qty),0) AS q FROM pantry_lots WHERE item_id=? AND opened=1`)
    .get(itemId) as { q: number };
  return r3(row.q);
}
export function unopenedPacks(db: DB, itemId: number): number {
  const row = db.prepare(`SELECT COUNT(*) AS c FROM pantry_lots WHERE item_id=? AND opened=0`)
    .get(itemId) as { c: number };
  return row.c;
}

export interface RemoveResult { removed: number; value: number; shortBy: number }

// FIFO across opened lots (oldest acquired first). Returns what actually moved;
// asking for more than exists removes what's there and reports the shortfall
// rather than throwing, because reality is the source of truth, not the DB.
function removeFifo(
  db: DB, itemId: number, qty: number, kind: "consume" | "discard",
  opts: { person?: string; mealEventId?: number | null; reason?: string | null; occurredAt?: string },
): RemoveResult {
  const item = getItem(db, itemId);
  if (!item) throw new Error(`pantry: no item ${itemId}`);
  if (item.tier === "staple") throw new Error(`pantry: "${item.name}" is a staple — use setStapleState, not ${kind}`);
  if (!(qty > 0)) throw new Error(`pantry: qty must be > 0`);
  const lots = db.prepare(
    `SELECT * FROM pantry_lots WHERE item_id=? AND opened=1 AND qty>0 ORDER BY acquired_at, id`
  ).all(itemId) as unknown as Lot[];

  let left = qty, removed = 0, value = 0;
  for (const lot of lots) {
    if (left <= 0) break;
    const take = Math.min(left, lot.qty ?? 0);
    if (take <= 0) continue;
    db.prepare(`UPDATE pantry_lots SET qty=? WHERE id=?`).run(r3((lot.qty ?? 0) - take), lot.id);
    const v = r2(take * lot.unit_cost);
    txn(db, { lotId: lot.id, itemId, kind, qty: -take, value: v, mealEventId: opts.mealEventId,
              reason: opts.reason, person: opts.person, occurredAt: opts.occurredAt });
    removed += take; value += v; left -= take;
  }
  return { removed: r3(removed), value: r2(value), shortBy: r3(Math.max(0, left)) };
}

/** Food eaten. Always explicit — the caller decides what was used (SPEC §1.7). */
export function consume(
  db: DB,
  x: { itemId: number; qty: number; person?: string; mealEventId?: number | null; reason?: string | null; occurredAt?: string },
): RemoveResult {
  return removeFifo(db, x.itemId, x.qty, "consume", x);
}

/** Food thrown away. Logged with its dollar value so waste can be totalled (SPEC §1.8). */
export function discard(
  db: DB,
  x: { itemId: number; qty: number; person?: string; reason?: string | null; occurredAt?: string },
): RemoveResult {
  return removeFifo(db, x.itemId, x.qty, "discard", { ...x, reason: x.reason ?? "thrown out" });
}

/** Reality-correction: set on-hand to an exact number without pretending it was eaten. */
export function adjust(
  db: DB, x: { itemId: number; toQty: number; person?: string; reason?: string | null; occurredAt?: string },
): { from: number; to: number } {
  const item = getItem(db, x.itemId);
  if (!item) throw new Error(`pantry: no item ${x.itemId}`);
  const from = onHand(db, x.itemId);
  const delta = r3(x.toQty - from);
  if (delta === 0) return { from, to: from };
  if (delta < 0) {
    removeFifo(db, x.itemId, -delta, "consume", { ...x, reason: x.reason ?? "manual adjustment" });
  } else {
    const lots = lotsForItem(db, x.itemId).filter(l => l.opened === 1);
    const target = lots[lots.length - 1];
    if (target) {
      db.prepare(`UPDATE pantry_lots SET qty=? WHERE id=?`).run(r3((target.qty ?? 0) + delta), target.id);
      txn(db, { lotId: target.id, itemId: x.itemId, kind: "adjust", qty: delta,
                value: r2(delta * target.unit_cost), person: x.person,
                reason: x.reason ?? "manual adjustment", occurredAt: x.occurredAt });
    } else {
      acquire(db, { itemId: x.itemId, qty: delta, unitCost: item.est_unit_cost,
                    source: "manual", person: x.person, acquiredAt: x.occurredAt });
    }
  }
  return { from, to: onHand(db, x.itemId) };
}

/* ----------------------------------------------------------------- staples -- */

/** Staples carry state, not quantity (SPEC §1.1). Flipped by hand. */
export function setStapleState(db: DB, itemId: number, state: StapleState, person = DEFAULT_PERSON): void {
  const item = getItem(db, itemId);
  if (!item) throw new Error(`pantry: no item ${itemId}`);
  if (item.tier !== "staple") throw new Error(`pantry: "${item.name}" is a counted item, not a staple`);
  db.prepare(`UPDATE pantry_items SET staple_state=? WHERE id=?`).run(state, itemId);
  txn(db, { itemId, kind: "adjust", qty: 0, value: 0, person, reason: `staple → ${state}` });
}

/* ------------------------------------------------------------------ views -- */

export interface ItemView extends PantryItem {
  on_hand: number;
  unopened_packs: number;
  /** Display string that tells the truth for both tiers and for sealed packs. */
  status: string;
}
function toView(db: DB, it: PantryItem): ItemView {
  const on_hand = it.tier === "counted" ? onHand(db, it.id) : 0;
  const packs = it.tier === "counted" ? unopenedPacks(db, it.id) : 0;
  let status: string;
  if (it.tier === "staple") status = it.staple_state;
  else if (on_hand > 0) status = `${on_hand} ${it.unit}${on_hand === 1 ? "" : "s"}`;
  else if (packs > 0) status = `${packs} unopened pack${packs === 1 ? "" : "s"}`;
  else status = "out";
  return { ...it, on_hand, unopened_packs: packs, status };
}
export function listItems(db: DB, opts: { location?: Location; tier?: Tier; category?: string } = {}): ItemView[] {
  const where: string[] = [], args: unknown[] = [];
  if (opts.location) { where.push("location=?"); args.push(opts.location); }
  if (opts.tier) { where.push("tier=?"); args.push(opts.tier); }
  if (opts.category) { where.push("category=?"); args.push(opts.category); }
  const sql = `SELECT * FROM pantry_items ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY category, name`;
  const rows = db.prepare(sql).all(...(args as any[])) as unknown as PantryItem[];
  return rows.map(r => toView(db, r));
}
export function itemView(db: DB, id: number): ItemView | undefined {
  const it = getItem(db, id);
  return it ? toView(db, it) : undefined;
}

/* ------------------------------------------------------------ cost / waste -- */

/** Cost of a meal = the value of the pantry it consumed (SPEC §3.3). */
export function mealCost(db: DB, mealEventId: number): { cost: number; linked: boolean; items: Array<{ name: string; qty: number; value: number }> } {
  const rows = db.prepare(
    `SELECT i.name AS name, -t.qty AS qty, t.value AS value
     FROM pantry_txn t JOIN pantry_items i ON i.id=t.item_id
     WHERE t.meal_event_id=? AND t.kind='consume'`
  ).all(mealEventId) as unknown as Array<{ name: string; qty: number; value: number }>;
  return { cost: r2(rows.reduce((s, r) => s + r.value, 0)), linked: rows.length > 0, items: rows };
}

export interface WasteRow { occurred_at: string; name: string; category: string; qty: number; unit: string; value: number; reason: string | null; person: string }
export function wasteRows(db: DB, opts: { from?: string; to?: string } = {}): WasteRow[] {
  const from = opts.from ?? "0000-01-01", to = opts.to ?? "9999-12-31";
  return db.prepare(
    `SELECT t.occurred_at, i.name, i.category, -t.qty AS qty, i.unit, t.value, t.reason, t.person
     FROM pantry_txn t JOIN pantry_items i ON i.id=t.item_id
     WHERE t.kind='discard' AND t.occurred_at>=? AND t.occurred_at<=?
     ORDER BY t.occurred_at DESC, t.id DESC`
  ).all(from, to) as unknown as WasteRow[];
}
export interface WasteSummary { total: number; count: number; byCategory: Array<{ category: string; value: number }>; rows: WasteRow[] }
export function wasteSummary(db: DB, opts: { from?: string; to?: string } = {}): WasteSummary {
  const rows = wasteRows(db, opts);
  const by = new Map<string, number>();
  for (const r of rows) by.set(r.category, r2((by.get(r.category) ?? 0) + r.value));
  return {
    total: r2(rows.reduce((s, r) => s + r.value, 0)),
    count: rows.length,
    byCategory: [...by.entries()].map(([category, value]) => ({ category, value })).sort((a, b) => b.value - a.value),
    rows,
  };
}
/** CSV for Excel (SPEC §1.8). Kept dependency-free on purpose — Excel opens CSV natively. */
export function wasteCsv(db: DB, opts: { from?: string; to?: string } = {}): string {
  const q = (s: unknown) => `"${String(s ?? "").replace(/"/g, '""')}"`;
  const rows = wasteRows(db, opts);
  const head = ["Date", "Item", "Category", "Quantity", "Unit", "Value", "Reason", "Person"].join(",");
  const body = rows.map(r => [q(r.occurred_at), q(r.name), q(r.category), r.qty, q(r.unit), r.value.toFixed(2), q(r.reason), q(r.person)].join(","));
  const total = rows.reduce((s, r) => s + r.value, 0);
  return [head, ...body, ["", q("TOTAL"), "", "", "", total.toFixed(2), "", ""].join(",")].join("\r\n");
}

/* --------------------------------------------------------- shopping list -- */

export interface ShoppingLine { item_id: number; name: string; category: string; reason: "out" | "low" | "recipe"; note?: string }
/**
 * Everything that plausibly needs buying, each as its own line so the UI can
 * render a checkbox per item and let the user uncheck what they don't want
 * (SPEC §1.10). Nothing here is ordered automatically.
 */
export function shoppingList(db: DB, opts: { extra?: Array<{ name: string; note?: string }> } = {}): ShoppingLine[] {
  const out: ShoppingLine[] = [];
  const staples = db.prepare(`SELECT * FROM pantry_items WHERE tier='staple' AND staple_state IN ('low','out') ORDER BY category, name`)
    .all() as unknown as PantryItem[];
  for (const s of staples) out.push({ item_id: s.id, name: s.name, category: s.category, reason: s.staple_state as "low" | "out" });

  const counted = db.prepare(`SELECT * FROM pantry_items WHERE tier='counted' ORDER BY category, name`)
    .all() as unknown as PantryItem[];
  for (const c of counted) {
    // Only suggest things actually bought before — not every item ever typed in.
    const bought = db.prepare(`SELECT COUNT(*) AS c FROM pantry_lots WHERE item_id=?`).get(c.id) as { c: number };
    if (bought.c > 0 && onHand(db, c.id) <= 0 && unopenedPacks(db, c.id) === 0)
      out.push({ item_id: c.id, name: c.name, category: c.category, reason: "out" });
  }
  for (const e of opts.extra ?? [])
    out.push({ item_id: 0, name: e.name, category: "recipe", reason: "recipe", note: e.note });
  return out;
}

/* ---------------------------------------------------------- pending orders -- */

export interface PendingLineInput { raw_name: string; qty?: number; unit_price?: number; is_food?: boolean }
export interface PendingLine { id: number; order_id: number; raw_name: string; qty: number; unit_price: number; matched_item_id: number | null; is_food: number; accepted: number }
export interface PendingOrder { id: number; source: string; order_ref: string | null; ordered_at: string; status: string; raw: string | null }

// Anything matching these is household supply, not food — pre-unchecked at the
// approval screen so the user doesn't have to do it every order (SPEC §1.4).
// NOTE the trailing `s?\b`: receipts say "Paper Towels", not "Paper Towel".
const NON_FOOD = /\b(paper towel|toilet paper|bath tissue|napkin|detergent|laundry|dish soap|soap|shampoo|conditioner|toothpaste|deodorant|razor|trash bag|foil|plastic wrap|sandwich bag|cleaner|bleach|sponge|diaper|wipe|battery|batteries|light bulb|pet food|cat litter|dog food)s?\b/i;
export function looksLikeFood(name: string): boolean { return !NON_FOOD.test(name); }

export function createPendingOrder(
  db: DB, x: { orderRef?: string | null; orderedAt?: string; source?: string; raw?: unknown; lines: PendingLineInput[] },
): number {
  const res = db.prepare(`INSERT INTO pantry_pending_orders (source,order_ref,ordered_at,raw) VALUES (?,?,?,?)`)
    .run(x.source ?? "walmart", x.orderRef ?? null, x.orderedAt ?? today(),
         x.raw ? JSON.stringify(x.raw) : null);
  const orderId = n(res.lastInsertRowid);
  const ins = db.prepare(
    `INSERT INTO pantry_pending_lines (order_id,raw_name,qty,unit_price,matched_item_id,is_food,accepted)
     VALUES (?,?,?,?,?,?,?)`
  );
  for (const l of x.lines) {
    const isFood = l.is_food ?? looksLikeFood(l.raw_name);
    const match = findItemByName(db, l.raw_name);
    ins.run(orderId, l.raw_name, l.qty ?? 1, l.unit_price ?? 0, match?.id ?? null, isFood ? 1 : 0, isFood ? 1 : 0);
  }
  return orderId;
}
export function listPendingOrders(db: DB): Array<PendingOrder & { lines: PendingLine[] }> {
  const orders = db.prepare(`SELECT * FROM pantry_pending_orders WHERE status='pending' ORDER BY ordered_at DESC, id DESC`)
    .all() as unknown as PendingOrder[];
  return orders.map(o => ({
    ...o,
    lines: db.prepare(`SELECT * FROM pantry_pending_lines WHERE order_id=? ORDER BY id`)
      .all(o.id) as unknown as PendingLine[],
  }));
}
export function setLineAccepted(db: DB, lineId: number, accepted: boolean): void {
  db.prepare(`UPDATE pantry_pending_lines SET accepted=? WHERE id=?`).run(accepted ? 1 : 0, lineId);
}
export function dismissOrder(db: DB, orderId: number): void {
  db.prepare(`UPDATE pantry_pending_orders SET status='dismissed' WHERE id=?`).run(orderId);
}

export interface ApproveOverride { lineId: number; accepted?: boolean; qty?: number; itemId?: number; tier?: Tier; unit?: string; location?: Location; category?: string; pack_based?: boolean }
/**
 * Approve a delivery. Only ACCEPTED, FOOD lines enter the inventory; unchecking
 * a line means it never arrived (SPEC §1.3). Pack-based items land sealed with
 * an unknown count, to be opened later (SPEC §1.2).
 */
export function approveOrder(
  db: DB, orderId: number, opts: { overrides?: ApproveOverride[]; person?: string } = {},
): { added: number; skipped: number; lotIds: number[] } {
  const order = db.prepare(`SELECT * FROM pantry_pending_orders WHERE id=?`).get(orderId) as PendingOrder | undefined;
  if (!order) throw new Error(`pantry: no pending order ${orderId}`);
  const byLine = new Map<number, ApproveOverride>();
  for (const o of opts.overrides ?? []) byLine.set(o.lineId, o);
  const lines = db.prepare(`SELECT * FROM pantry_pending_lines WHERE order_id=? ORDER BY id`)
    .all(orderId) as unknown as PendingLine[];

  const lotIds: number[] = []; let skipped = 0;
  for (const line of lines) {
    const ov: Partial<ApproveOverride> = byLine.get(line.id) ?? {};
    const accepted = ov.accepted ?? line.accepted === 1;
    if (!accepted || line.is_food === 0) { skipped++; continue; }
    const qty = ov.qty ?? line.qty;
    let itemId = ov.itemId ?? line.matched_item_id ?? undefined;
    if (!itemId) {
      itemId = upsertItem(db, {
        name: line.raw_name, tier: ov.tier ?? "counted", unit: ov.unit ?? "each",
        location: ov.location ?? "pantry", category: ov.category ?? "other",
        pack_based: ov.pack_based ?? false, est_unit_cost: line.unit_price,
        person: opts.person,
      });
    }
    const item = getItem(db, itemId)!;
    if (item.tier === "staple") {
      db.prepare(`UPDATE pantry_items SET staple_state='have' WHERE id=?`).run(itemId);
      continue;
    }
    lotIds.push(acquire(db, {
      itemId, qty: item.pack_based ? undefined : qty,
      unitCost: item.pack_based ? undefined : line.unit_price,
      packCost: line.unit_price * qty, sealed: item.pack_based === 1,
      source: "walmart", acquiredAt: order.ordered_at, person: opts.person,
    }));
  }
  db.prepare(`UPDATE pantry_pending_orders SET status='approved' WHERE id=?`).run(orderId);
  return { added: lotIds.length, skipped, lotIds };
}

/* ------------------------------------------------------------------ recap -- */

export interface PantrySummary {
  counts: { items: number; counted: number; staples: number; out: number; low: number };
  pendingOrders: number;
  sealedPacks: Array<{ lot_id: number; item_id: number; name: string; unit: string; acquired_at: string }>;
  waste30: number;
}
export function summary(db: DB, asOf = today()): PantrySummary {
  const items = listItems(db);
  const from = new Date(new Date(asOf + "T00:00:00").getTime() - 30 * 86400000).toISOString().slice(0, 10);
  return {
    counts: {
      items: items.length,
      counted: items.filter(i => i.tier === "counted").length,
      staples: items.filter(i => i.tier === "staple").length,
      out: items.filter(i => i.status === "out" || i.staple_state === "out" && i.tier === "staple").length,
      low: items.filter(i => i.tier === "staple" && i.staple_state === "low").length,
    },
    pendingOrders: (db.prepare(`SELECT COUNT(*) AS c FROM pantry_pending_orders WHERE status='pending'`).get() as { c: number }).c,
    sealedPacks: sealedLots(db).map(l => ({ lot_id: l.id, item_id: l.item_id, name: l.name, unit: l.unit, acquired_at: l.acquired_at })),
    waste30: wasteSummary(db, { from, to: asOf }).total,
  };
}
