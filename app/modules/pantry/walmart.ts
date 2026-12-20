// Walmart order → pending pantry order (PANTRY_SPEC §1.3).
//
// Two ways in, one parser:
//   1. PASTE — copy the order confirmation email, or the order page on
//      walmart.com, into the Pantry page. Works with no setup at all.
//   2. MAILBOX — scripts/walmart_pull.py reads order emails over IMAP and posts
//      the text here. Needs a Gmail app password (see docs/WALMART_ORDERS.md).
//
// Why not Hotmail, as originally planned: Microsoft finished switching off
// basic-auth/app-password IMAP for Outlook.com accounts on 2026-04-30, so the
// Pi can no longer log into a Hotmail mailbox with a password at all.
//
// HONEST LIMITATION: this parser was written from the common shapes of Walmart
// order text, not from one of the owner's real emails. It is deliberately
// tolerant (qty on its own line, "Qty: 2", "2 x", prices before or after), and
// the approval screen exists precisely so a misread line gets unchecked or
// corrected rather than silently stocked. The first real order should be used to
// tune it — the raw text is stored on every pending order for exactly that.

import { type DB } from "../../shared/db.ts";
import { createPendingOrder } from "./index.ts";

export interface ParsedLine { raw_name: string; qty: number; unit_price: number }
export interface ParsedOrder { orderRef: string | null; orderedAt: string | null; lines: ParsedLine[] }

const PRICE = /\$\s?(\d{1,4}(?:,\d{3})*\.\d{2})/;
const QTY = /\b(?:qty|quantity)\s*[:.]?\s*(\d{1,3})\b/i;
const LEADING_QTY = /^(\d{1,3})\s*[x×]\s+(.+)$/i;
const TRAILING_QTY = /^(.+?)\s+[x×]\s*(\d{1,3})$/i;

// Lines that are never products.
const BOILER = /^(sub ?total|total|order total|tax(es)?|estimated tax|delivery( fee)?|driver tip|tip|savings|you saved|bag fee|shipping|payment|visa|mastercard|discover|amex|ending in|order (number|#|date|placed)|thanks|thank you|arriving|delivered|substitut|view order|track|questions|help|walmart|items?\s*\(|\d+ items?|shipped|pickup|free|express|return|price per|each|count|weight|lb|oz)\b/i;

function isNameCandidate(l: string): boolean {
  if (l.length < 3 || l.length > 140) return false;
  if (BOILER.test(l)) return false;
  if (PRICE.test(l) && l.replace(PRICE, "").trim().length < 3) return false; // a bare price
  if (QTY.test(l) && l.replace(QTY, "").trim().length < 3) return false;       // a bare qty
  if (/^[\d\s$.,/-]+$/.test(l)) return false;                                 // only numbers
  return /[a-z]/i.test(l);
}
const money = (s: string) => Number(s.replace(/,/g, ""));
const clean = (s: string) => s.replace(PRICE, "").replace(QTY, "").replace(/\s{2,}/g, " ").replace(/[\s,·•|-]+$/, "").trim();

export function parseWalmartOrder(text: string): ParsedOrder {
  const lines = String(text ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map(l => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const refM = String(text).match(/order\s*(?:number|no\.?|#)\s*[:#]?\s*([0-9][0-9-]{6,})/i);
  const dateM = String(text).match(/(?:order(?:ed)?|placed)\s*(?:on|date)?\s*[:]?\s*([a-z]{3,9}\.? \d{1,2},? \d{4})/i);
  let orderedAt: string | null = null;
  if (dateM) { const t = Date.parse(dateM[1].replace(".", "")); if (!Number.isNaN(t)) orderedAt = new Date(t).toISOString().slice(0, 10); }

  const out: ParsedLine[] = [];
  const used = new Set<number>();

  const nearestPrice = (i: number): number | null => {
    for (const j of [i, i + 1, i - 1, i + 2, i - 2]) {
      if (j < 0 || j >= lines.length) continue;
      const m = lines[j].match(PRICE);
      if (m && !BOILER.test(lines[j])) { used.add(j); return money(m[1]); }
    }
    return null;
  };

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];

    // "2 x Great Value Milk $6.48"  /  "Great Value Milk x 2 $6.48"
    const lead = l.match(LEADING_QTY), trail = l.match(TRAILING_QTY);
    if ((lead || trail) && !BOILER.test(l)) {
      const qty = Number(lead ? lead[1] : trail![2]);
      const name = clean(lead ? lead[2] : trail![1]);
      if (isNameCandidate(name)) {
        const p = nearestPrice(i);
        out.push({ raw_name: name, qty, unit_price: p != null ? Math.round((p / qty) * 100) / 100 : 0 });
        used.add(i);
        continue;
      }
    }

    // A quantity marker, on its own line or inline: name is on this line or above.
    const q = l.match(QTY);
    if (q) {
      const qty = Number(q[1]);
      let name = clean(l);
      let at = i;
      if (!isNameCandidate(name)) {
        name = "";
        for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
          if (used.has(j)) break;
          const c = clean(lines[j]);
          if (isNameCandidate(c)) { name = c; at = j; break; }
        }
      }
      if (!name) continue;
      const p = nearestPrice(i) ?? nearestPrice(at);
      used.add(i); used.add(at);
      out.push({ raw_name: name, qty, unit_price: p != null ? Math.round((p / qty) * 100) / 100 : 0 });
    }
  }

  // Merge exact duplicates (the same item listed twice adds up).
  const merged = new Map<string, ParsedLine>();
  for (const x of out) {
    const k = x.raw_name.toLowerCase();
    const hit = merged.get(k);
    if (hit) hit.qty += x.qty; else merged.set(k, { ...x });
  }
  return { orderRef: refM ? refM[1] : null, orderedAt, lines: [...merged.values()] };
}

/* ----------------------------------------------------------------- import -- */


export interface ImportResult { ok: boolean; orderId?: number; lines: number; duplicate?: boolean; reason?: string }

/**
 * Parse order text and queue it for approval. The same order number is never
 * queued twice — the mailbox poller and a paste can both see one order.
 * Nothing reaches the pantry until it's approved on the Pantry page.
 */
export function importWalmartOrder(db: DB, text: string, source: "paste" | "email" = "paste"): ImportResult {
  const p = parseWalmartOrder(text);
  if (!p.lines.length) {
    return { ok: false, lines: 0, reason: "Couldn't find any items in that text. Try copying the whole email or order page, including the Qty lines." };
  }
  if (p.orderRef) {
    const dup = db.prepare(`SELECT id FROM pantry_pending_orders WHERE order_ref=?`).get(p.orderRef) as { id: number } | undefined;
    if (dup) return { ok: true, orderId: dup.id, lines: p.lines.length, duplicate: true, reason: "That order is already here." };
  }
  const orderId = createPendingOrder(db, {
    orderRef: p.orderRef, orderedAt: p.orderedAt ?? undefined, source: "walmart",
    raw: { source, text: String(text).slice(0, 20000) },   // kept so the parser can be tuned on real orders
    lines: p.lines.map(l => ({ raw_name: l.raw_name, qty: l.qty, unit_price: l.unit_price })),
  });
  return { ok: true, orderId, lines: p.lines.length };
}
