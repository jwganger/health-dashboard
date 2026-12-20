// Gating test for the pantry module (app/modules/pantry/README.md §"Gating test").
// Everything here is ground truth: a row is in the DB or it isn't.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import {
  initPantry, upsertItem, acquire, openPack, consume, discard, adjust,
  onHand, unopenedPacks, setStapleState, listItems, itemView,
  mealCost, wasteSummary, wasteCsv, shoppingList,
  createPendingOrder, listPendingOrders, approveOrder, looksLikeFood,
  findItemByName, summary,
} from "../../app/modules/pantry/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initPantry(db); });

const tenders = () => upsertItem(db, {
  name: "Chicken Tenders", tier: "counted", unit: "tender", location: "freezer",
  category: "protein", pack_based: true, kcal: 60, protein_g: 12,
});
const beans = () => upsertItem(db, { name: "Black Beans", tier: "counted", unit: "can", category: "grain" });
const oil = () => upsertItem(db, { name: "Olive Oil", tier: "staple", unit: "bottle", category: "condiment" });

describe("counted items: acquire, on-hand, FIFO consume", () => {
  it("acquiring adds units and consuming removes them", () => {
    const id = beans();
    acquire(db, { itemId: id, qty: 4, unitCost: 1.25, source: "walmart", acquiredAt: "2026-08-01" });
    assert.equal(onHand(db, id), 4);
    const r = consume(db, { itemId: id, qty: 1 });
    assert.equal(r.removed, 1);
    assert.equal(r.value, 1.25);
    assert.equal(onHand(db, id), 3);
  });

  it("consumes the OLDEST lot first, so cost follows the batch actually used", () => {
    const id = beans();
    acquire(db, { itemId: id, qty: 2, unitCost: 1.00, acquiredAt: "2026-08-01" });
    acquire(db, { itemId: id, qty: 2, unitCost: 2.00, acquiredAt: "2026-08-05" });
    const first = consume(db, { itemId: id, qty: 2 });
    assert.equal(first.value, 2.00);            // 2 × $1.00 from the older lot
    const second = consume(db, { itemId: id, qty: 1 });
    assert.equal(second.value, 2.00);           // 1 × $2.00 from the newer lot
    assert.equal(onHand(db, id), 1);
  });

  it("removes what exists and reports the shortfall rather than throwing", () => {
    const id = beans();
    acquire(db, { itemId: id, qty: 2, unitCost: 1 });
    const r = consume(db, { itemId: id, qty: 5 });
    assert.equal(r.removed, 2);
    assert.equal(r.shortBy, 3);
    assert.equal(onHand(db, id), 0);
  });

  it("adjust sets on-hand to an exact number in both directions", () => {
    const id = beans();
    acquire(db, { itemId: id, qty: 5, unitCost: 1 });
    assert.deepEqual(adjust(db, { itemId: id, toQty: 3 }), { from: 5, to: 3 });
    assert.deepEqual(adjust(db, { itemId: id, toQty: 6 }), { from: 3, to: 6 });
  });
});

describe("pack-based items (chicken tenders, SPEC §1.2)", () => {
  it("a sealed pack reports as an unopened pack, not as units", () => {
    const id = tenders();
    acquire(db, { itemId: id, packCost: 12.00, source: "walmart", acquiredAt: "2026-08-01" });
    assert.equal(onHand(db, id), 0);
    assert.equal(unopenedPacks(db, id), 1);
    assert.equal(itemView(db, id)!.status, "1 unopened pack");
  });

  it("opening the pack sets the count and divides the price per tender", () => {
    const id = tenders();
    const lot = acquire(db, { itemId: id, packCost: 12.00, source: "walmart" });
    const unitCost = openPack(db, lot, 11);
    assert.equal(unitCost, 1.091);              // 12.00 / 11
    assert.equal(onHand(db, id), 11);
    assert.equal(unopenedPacks(db, id), 0);
    assert.equal(itemView(db, id)!.status, "11 tenders");
  });

  it("tenders decrement one at a time once the pack is open", () => {
    const id = tenders();
    const lot = acquire(db, { itemId: id, packCost: 12.00 });
    openPack(db, lot, 11);
    consume(db, { itemId: id, qty: 3 });
    assert.equal(onHand(db, id), 8);
  });

  it("refuses to open a pack twice, or with a nonsense count", () => {
    const id = tenders();
    const lot = acquire(db, { itemId: id, packCost: 12 });
    openPack(db, lot, 10);
    assert.throws(() => openPack(db, lot, 10), /already open/);
    const lot2 = acquire(db, { itemId: id, packCost: 12 });
    assert.throws(() => openPack(db, lot2, 0), /must be > 0/);
  });
});

describe("staples carry state, not quantity (SPEC §1.1)", () => {
  it("flips have → low → out and never decrements", () => {
    const id = oil();
    assert.equal(itemView(db, id)!.status, "have");
    setStapleState(db, id, "low");
    assert.equal(itemView(db, id)!.status, "low");
    setStapleState(db, id, "out");
    assert.equal(itemView(db, id)!.status, "out");
  });

  it("rejects consume on a staple on purpose", () => {
    const id = oil();
    assert.throws(() => consume(db, { itemId: id, qty: 1 }), /staple/);
  });

  it("rejects setStapleState on a counted item", () => {
    const id = beans();
    assert.throws(() => setStapleState(db, id, "low"), /counted item/);
  });
});

describe("waste log (SPEC §1.8)", () => {
  it("discarding records the dollar value and totals it", () => {
    const id = beans();
    acquire(db, { itemId: id, qty: 4, unitCost: 1.25, acquiredAt: "2026-08-01" });
    const r = discard(db, { itemId: id, qty: 2, reason: "moldy", occurredAt: "2026-08-05" });
    assert.equal(r.value, 2.50);
    const w = wasteSummary(db);
    assert.equal(w.total, 2.50);
    assert.equal(w.count, 1);
    assert.equal(w.byCategory[0].category, "grain");
    assert.equal(onHand(db, id), 2);
  });

  it("separates waste from consumption in the totals", () => {
    const id = beans();
    acquire(db, { itemId: id, qty: 4, unitCost: 1.00 });
    consume(db, { itemId: id, qty: 2 });
    discard(db, { itemId: id, qty: 1, reason: "spoiled" });
    assert.equal(wasteSummary(db).total, 1.00);   // the eaten 2 are not waste
  });

  it("exports CSV with a TOTAL row Excel can read", () => {
    const id = beans();
    acquire(db, { itemId: id, qty: 3, unitCost: 2.00 });
    discard(db, { itemId: id, qty: 2, reason: "forgot about it", occurredAt: "2026-08-05" });
    const csv = wasteCsv(db);
    assert.match(csv, /^Date,Item,Category,Quantity,Unit,Value,Reason,Person/);
    assert.match(csv, /"Black Beans"/);
    assert.match(csv, /"TOTAL",,,,4\.00/);
  });
});

describe("cost per meal (SPEC §3.3)", () => {
  it("sums only the pantry consumed by that meal", () => {
    const t = tenders(), b = beans();
    const lot = acquire(db, { itemId: t, packCost: 11.00 });
    openPack(db, lot, 11);                        // $1.00 per tender
    acquire(db, { itemId: b, qty: 2, unitCost: 1.50 });
    consume(db, { itemId: t, qty: 3, mealEventId: 99 });
    consume(db, { itemId: b, qty: 1, mealEventId: 99 });
    consume(db, { itemId: b, qty: 1, mealEventId: 100 });   // a different meal
    const c = mealCost(db, 99);
    assert.equal(c.linked, true);
    assert.equal(c.cost, 4.50);                   // 3×1.00 + 1×1.50
    assert.equal(c.items.length, 2);
    assert.equal(mealCost(db, 100).cost, 1.50);
  });

  it("says a meal is unlinked rather than pretending it cost $0", () => {
    assert.equal(mealCost(db, 12345).linked, false);
  });
});

describe("shopping list (SPEC §1.10)", () => {
  it("lists low/out staples and counted items that ran out, each separately", () => {
    const b = beans(), o = oil();
    const rice = upsertItem(db, { name: "Rice", tier: "counted", unit: "bag", category: "grain" });
    acquire(db, { itemId: b, qty: 1, unitCost: 1 });
    consume(db, { itemId: b, qty: 1 });           // bought before, now at zero
    setStapleState(db, o, "low");
    const list = shoppingList(db, { extra: [{ name: "Fresh basil", note: "for the pesto" }] });
    const names = list.map(l => l.name);
    assert.ok(names.includes("Black Beans"));
    assert.ok(names.includes("Olive Oil"));
    assert.ok(names.includes("Fresh basil"));
    assert.ok(!names.includes("Rice"), "never bought, so don't suggest it");
    assert.equal(list.find(l => l.name === "Olive Oil")!.reason, "low");
    void rice;
  });
});

describe("Walmart order approval (SPEC §1.3, §1.4)", () => {
  const order = () => createPendingOrder(db, {
    orderRef: "W-1234", orderedAt: "2026-08-06",
    lines: [
      { raw_name: "Great Value Black Beans", qty: 4, unit_price: 1.25 },
      { raw_name: "Chicken Tenders", qty: 1, unit_price: 12.00 },
      { raw_name: "Bounty Paper Towels", qty: 1, unit_price: 9.99 },
    ],
  });

  it("flags non-food lines so they're pre-unchecked", () => {
    assert.equal(looksLikeFood("Bounty Paper Towels"), false);
    assert.equal(looksLikeFood("Tide Laundry Detergent"), false);
    assert.equal(looksLikeFood("Great Value Black Beans"), true);
    const id = order();
    const lines = listPendingOrders(db).find(o => o.id === id)!.lines;
    assert.equal(lines.find(l => /Paper Towels/.test(l.raw_name))!.is_food, 0);
    assert.equal(lines.find(l => /Black Beans/.test(l.raw_name))!.is_food, 1);
  });

  it("matches a line to an existing pantry item by name", () => {
    tenders();
    const id = order();
    const line = listPendingOrders(db).find(o => o.id === id)!.lines.find(l => l.raw_name === "Chicken Tenders")!;
    assert.ok(line.matched_item_id, "should match the existing Chicken Tenders item");
  });

  it("only accepted food lines enter the inventory", () => {
    tenders();
    const id = order();
    const res = approveOrder(db, id);
    assert.equal(res.added, 2);       // beans + tenders; paper towels skipped
    assert.equal(res.skipped, 1);
    const bean = findItemByName(db, "Great Value Black Beans")!;
    assert.equal(onHand(db, bean.id), 4);
    const t = findItemByName(db, "Chicken Tenders")!;
    assert.equal(unopenedPacks(db, t.id), 1, "pack-based items arrive sealed");
    assert.equal(listPendingOrders(db).length, 0, "approved orders leave the queue");
  });

  it("unchecking a line keeps it out of the inventory", () => {
    const id = order();
    const lines = listPendingOrders(db).find(o => o.id === id)!.lines;
    const beansLine = lines.find(l => /Black Beans/.test(l.raw_name))!;
    approveOrder(db, id, { overrides: [{ lineId: beansLine.id, accepted: false }] });
    assert.equal(findItemByName(db, "Great Value Black Beans"), undefined);
  });

  it("honours a corrected quantity at approval time", () => {
    const id = order();
    const beansLine = listPendingOrders(db).find(o => o.id === id)!.lines
      .find(l => /Black Beans/.test(l.raw_name))!;
    approveOrder(db, id, { overrides: [{ lineId: beansLine.id, qty: 2 }] });
    assert.equal(onHand(db, findItemByName(db, "Great Value Black Beans")!.id), 2);
  });
});

describe("views and summary", () => {
  it("does not duplicate an item when the same barcode is scanned twice", () => {
    const a = upsertItem(db, { name: "Peanut Butter", barcode: "051500255162" });
    const b = upsertItem(db, { name: "Peanut Butter", barcode: "051500255162" });
    assert.equal(a, b);
    assert.equal(listItems(db).length, 1);
  });

  it("summarizes counts, sealed packs and 30-day waste", () => {
    const t = tenders(), b = beans(), o = oil();
    acquire(db, { itemId: t, packCost: 12 });
    acquire(db, { itemId: b, qty: 3, unitCost: 1 });
    discard(db, { itemId: b, qty: 1, occurredAt: "2026-08-05" });
    setStapleState(db, o, "low");
    const s = summary(db, "2026-08-08");
    assert.equal(s.counts.items, 3);
    assert.equal(s.counts.staples, 1);
    assert.equal(s.counts.low, 1);
    assert.equal(s.sealedPacks.length, 1);
    assert.equal(s.sealedPacks[0].name, "Chicken Tenders");
    assert.equal(s.waste30, 1.00);
  });
});
