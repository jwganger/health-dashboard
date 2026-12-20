// Walmart order import. The parser is written from common shapes of order text,
// not from one of the owner's real emails (see app/modules/pantry/walmart.ts), so
// these tests cover several layouts and — more importantly — prove that nothing
// reaches the pantry without going through the approval screen.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initPantry, listPendingOrders, approveOrder, listItems } from "../../app/modules/pantry/index.ts";
import { parseWalmartOrder, importWalmartOrder } from "../../app/modules/pantry/walmart.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initPantry(db); });

// Email-style: name, then price, then qty on separate lines, with totals below.
const EMAIL = `Thanks for your order, Alex
Order number: 2000134-55512345
Ordered on Sep 20, 2026

Great Value Large White Eggs, 18 Count
$4.72
Qty 2

Tyson Chicken Breast Tenderloins, 2.5 lb Bag
$12.97
Qty 1

Bounty Paper Towels, 6 Double Rolls
$16.97
Qty 1

Subtotal $39.38
Estimated tax $1.20
Driver tip $5.00
Order total $45.58`;

// Order-page style: name and qty on one line, price on the next.
const PAGE = `Order# 2000134-99998888
Broccoli Florets, 12 oz Qty: 3
$5.94
Great Value 2% Milk, 1 Gallon Qty: 1
$3.48
Total $9.42`;

// Compact style: "2 x Name $price".
const COMPACT = `Order number 2000134-11112222
2 x Black Beans 15 oz $1.96
1 x Olive Oil 16.9 fl oz $6.98`;

describe("reading Walmart order text", () => {
  it("reads an email with name, price and qty on separate lines", () => {
    const p = parseWalmartOrder(EMAIL);
    assert.equal(p.orderRef, "2000134-55512345");
    assert.equal(p.orderedAt, "2026-09-20");
    const names = p.lines.map(l => l.raw_name);
    assert.ok(names.includes("Great Value Large White Eggs, 18 Count"), names.join(" | "));
    assert.ok(names.includes("Tyson Chicken Breast Tenderloins, 2.5 lb Bag"));
    const eggs = p.lines.find(l => /Eggs/.test(l.raw_name))!;
    assert.equal(eggs.qty, 2);
    assert.equal(eggs.unit_price, 2.36, "line total $4.72 over 2 = $2.36 each");
  });

  it("never mistakes the totals, tax or tip for an item", () => {
    const names = parseWalmartOrder(EMAIL).lines.map(l => l.raw_name.toLowerCase()).join(" | ");
    for (const junk of ["subtotal", "tax", "tip", "order total"]) assert.ok(!names.includes(junk), `${junk} was read as an item: ${names}`);
  });

  it("reads an order page with qty on the same line", () => {
    const p = parseWalmartOrder(PAGE);
    assert.equal(p.orderRef, "2000134-99998888");
    const broc = p.lines.find(l => /Broccoli/.test(l.raw_name))!;
    assert.equal(broc.qty, 3);
    assert.equal(broc.unit_price, 1.98);
    assert.equal(p.lines.length, 2);
  });

  it("reads '2 x Name $price' lines", () => {
    const p = parseWalmartOrder(COMPACT);
    const beans = p.lines.find(l => /Black Beans/.test(l.raw_name))!;
    assert.equal(beans.qty, 2);
    assert.equal(beans.unit_price, 0.98);
  });

  it("finds nothing in text that isn't an order, rather than inventing items", () => {
    assert.equal(parseWalmartOrder("Hi Alex, see you Tuesday.").lines.length, 0);
  });
});

describe("importing goes through the approval screen", () => {
  it("queues the order — nothing is stocked until it's approved", () => {
    const r = importWalmartOrder(db, EMAIL);
    assert.equal(r.ok, true);
    assert.equal(listItems(db).length, 0, "no pantry items before approval");
    const pending = listPendingOrders(db);
    assert.equal(pending.length, 1);
    const towels = pending[0].lines.find(l => /Paper Towels/.test(l.raw_name))!;
    assert.equal(towels.is_food, 0, "paper towels arrive pre-unchecked");
  });

  it("stocks the food lines once approved, and skips the paper towels", () => {
    const { orderId } = importWalmartOrder(db, EMAIL);
    const res = approveOrder(db, orderId!);
    assert.equal(res.skipped, 1);
    assert.ok(listItems(db).some(i => /Eggs/.test(i.name)));
    assert.ok(!listItems(db).some(i => /Paper Towels/.test(i.name)));
  });

  it("won't queue the same order twice (paste and email can both see it)", () => {
    importWalmartOrder(db, EMAIL);
    const again = importWalmartOrder(db, EMAIL, "email");
    assert.equal(again.duplicate, true);
    assert.equal(listPendingOrders(db).length, 1);
  });

  it("keeps the original text so the parser can be tuned on real orders", () => {
    importWalmartOrder(db, EMAIL);
    assert.match(listPendingOrders(db)[0].raw ?? "", /Tenderloins/);
  });

  it("explains itself when it can't find anything", () => {
    const r = importWalmartOrder(db, "nothing useful here");
    assert.equal(r.ok, false);
    assert.match(r.reason ?? "", /Couldn't find any items/);
  });
});
