// End-to-end over HTTP: the pantry API is the surface the wife's future install
// will call remotely (PANTRY_SPEC §1.14), so it gets tested as a real server,
// not just as module functions.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { openDb } from "../../app/shared/db.ts";
import { createServer, bootstrap } from "../../app/backend/app.ts";

let server: Server, base: string;
before(async () => {
  const db = openDb(":memory:"); bootstrap(db);
  server = createServer(db);
  await new Promise<void>(r => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
after(() => server.close());

const post = (path: string, body: unknown) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const get = (path: string) => fetch(base + path);

describe("pantry API", () => {
  it("starts empty and reports a coherent summary", async () => {
    const s = await (await get("/api/pantry/summary")).json();
    assert.equal(s.counts.items, 0);
    assert.equal(s.pendingOrders, 0);
    assert.equal(s.waste30, 0);
  });

  it("creates an item, acquires stock, and reads it back", async () => {
    const created = await post("/api/pantry/items", { name: "Black Beans", unit: "can", category: "grain" });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    assert.equal((await post("/api/pantry/acquire", { itemId: id, qty: 4, unitCost: 1.25, source: "walmart" })).status, 201);
    const view = await (await get(`/api/pantry/item?id=${id}`)).json();
    assert.equal(view.on_hand, 4);
    assert.equal(view.status, "4 cans");
  });

  it("runs the full chicken-tender flow over HTTP", async () => {
    const { id } = await (await post("/api/pantry/items", {
      name: "Chicken Tenders", unit: "tender", location: "freezer", category: "protein", pack_based: true,
    })).json();
    const { lotId } = await (await post("/api/pantry/acquire", { itemId: id, packCost: 12.00, source: "walmart" })).json();

    let view = await (await get(`/api/pantry/item?id=${id}`)).json();
    assert.equal(view.status, "1 unopened pack");
    const sealed = await (await get("/api/pantry/sealed")).json();
    assert.ok(sealed.some((l: any) => l.id === lotId));

    const { unitCost } = await (await post("/api/pantry/open-pack", { lotId, count: 11 })).json();
    assert.equal(unitCost, 1.091);

    await post("/api/pantry/consume", { itemId: id, qty: 3, mealEventId: 501 });
    view = await (await get(`/api/pantry/item?id=${id}`)).json();
    assert.equal(view.on_hand, 8);

    const cost = await (await get("/api/pantry/meal-cost?mealEventId=501")).json();
    assert.equal(cost.linked, true);
    assert.equal(cost.cost, 3.27);   // 3 × 1.091, rounded to cents
  });

  it("flips a staple and puts it on the shopping list", async () => {
    const { id } = await (await post("/api/pantry/items", { name: "Olive Oil", tier: "staple", unit: "bottle", category: "condiment" })).json();
    await post("/api/pantry/staple", { itemId: id, state: "out" });
    const list = await (await get("/api/pantry/shopping-list")).json();
    const line = list.find((l: any) => l.name === "Olive Oil");
    assert.ok(line, "an out staple belongs on the list");
    assert.equal(line.reason, "out");
  });

  it("logs waste and exports it as CSV", async () => {
    const { id } = await (await post("/api/pantry/items", { name: "Spinach", unit: "bag", category: "produce" })).json();
    await post("/api/pantry/acquire", { itemId: id, qty: 2, unitCost: 3.00 });
    await post("/api/pantry/discard", { itemId: id, qty: 1, reason: "slimy" });
    const waste = await (await get("/api/pantry/waste")).json();
    assert.equal(waste.total, 3.00);

    const csvRes = await get("/api/pantry/waste.csv");
    assert.match(csvRes.headers.get("content-type") ?? "", /text\/csv/);
    assert.match(csvRes.headers.get("content-disposition") ?? "", /pantry-waste\.csv/);
    const csv = await csvRes.text();
    assert.match(csv, /Spinach/);
    assert.match(csv, /TOTAL/);
  });

  // The barcode→nutrition lookup itself is network (Open Food Facts) and is
  // covered offline in tests/modules/foods.test.ts. Here we prove the rest of
  // the scan path: create-once, stock, and re-scan without duplicating.
  it("scan-to-stock creates the item once and adds stock each time", async () => {
    const first = await post("/api/pantry/scan", { barcode: "099482412345", name: "Almond Butter", qty: 1, unitCost: 7.98, location: "pantry", category: "other" });
    assert.equal(first.status, 201);
    const a = await first.json();
    assert.equal(a.ok, true);
    assert.match(a.spoken, /Added Almond Butter/);

    const second = await post("/api/pantry/scan", { barcode: "099482412345", qty: 2, unitCost: 7.98 });
    const b = await second.json();
    assert.equal(b.item.id, a.item.id, "same barcode must not create a second item");
    assert.equal(b.item.on_hand, 3, "1 + 2");
  });

  it("voice moves inventory and answers in a sentence", async () => {
    const { id } = await (await post("/api/pantry/items", { name: "Cage Free Eggs", unit: "egg", location: "fridge", category: "protein" })).json();
    await post("/api/pantry/acquire", { itemId: id, qty: 12, unitCost: 0.35 });
    const r = await (await post("/api/voice", { text: "ate two eggs" })).json();
    assert.equal(r.ok, true);
    assert.match(r.spoken, /Logged 2 eggs of Cage Free Eggs\. 10 left\./);
    const view = await (await get(`/api/pantry/item?id=${id}`)).json();
    assert.equal(view.on_hand, 10);
  });

  it("takes a pending order, honours the checkboxes, and stocks the rest", async () => {
    const created = await post("/api/pantry/orders", {
      orderRef: "W-9001", orderedAt: "2026-08-07",
      lines: [
        { raw_name: "Great Value Rice", qty: 2, unit_price: 2.50 },
        { raw_name: "Bounty Paper Towels", qty: 1, unit_price: 9.99 },
        { raw_name: "Broccoli Florets", qty: 1, unit_price: 2.98 },
      ],
    });
    assert.equal(created.status, 201);
    const { id: orderId } = await created.json();

    const orders = await (await get("/api/pantry/orders")).json();
    const order = orders.find((o: any) => o.id === orderId);
    assert.ok(order, "the order should be waiting for approval");
    assert.equal(order.lines.find((l: any) => /Paper Towels/.test(l.raw_name)).is_food, 0);

    // Broccoli never arrived — uncheck it.
    const broccoli = order.lines.find((l: any) => /Broccoli/.test(l.raw_name));
    const res = await (await post("/api/pantry/orders/approve", {
      orderId, overrides: [{ lineId: broccoli.id, accepted: false }],
    })).json();
    assert.equal(res.added, 1);      // rice only
    assert.equal(res.skipped, 2);    // paper towels + the unchecked broccoli

    const items = await (await get("/api/pantry/items")).json();
    assert.ok(items.some((i: any) => i.name === "Great Value Rice"));
    assert.ok(!items.some((i: any) => /Paper Towels/.test(i.name)), "non-food stays out of the pantry");
    assert.ok(!items.some((i: any) => /Broccoli/.test(i.name)), "unchecked lines stay out of the pantry");
    assert.equal((await (await get("/api/pantry/orders")).json()).length, 0);
  });
});
