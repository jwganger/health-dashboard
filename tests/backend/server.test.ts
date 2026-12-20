import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { openDb } from "../../app/shared/db.ts";
import { createServer, bootstrap } from "../../app/backend/app.ts";
import { logDraw } from "../../app/modules/bloodwork/index.ts";
import { createTarget } from "../../app/modules/goals/index.ts";

let server: Server, base: string;
before(async () => {
  const db = openDb(":memory:"); bootstrap(db);
  createTarget(db, { kind: "habit", definition_id: null, label: "Days smoke-free", target_value: null, direction: "days_since", range_low: null, range_high: null, start_date: "2026-07-02" });
  logDraw(db, { date: "2026-06-01", source: "Quest", markers: [{ key: "ldl", value: 128, ref_low: 0, ref_high: 100 }] });
  server = createServer(db);
  await new Promise<void>(r => server.listen(0, r));
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
after(() => server.close());

describe("slice 2 — backend serves the UI + API", () => {
  it("serves the dashboard page (iPhone + PC ready)", async () => {
    const r = await fetch(base + "/"); assert.equal(r.status, 200);
    const html = await r.text();
    assert.match(html, /Health Dashboard/);
    assert.match(html, /name="viewport"/); // responsive for iPhone
  });
  it("health + core endpoints return JSON", async () => {
    assert.deepEqual(await (await fetch(base + "/api/health")).json(), { ok: true });
    for (const p of ["/api/goals", "/api/meds", "/api/supplements/suggestions", "/api/nutrition/plan", "/api/wearable", "/api/genome"]) {
      assert.equal((await fetch(base + p)).status, 200, p);
    }
  });
  it("wearable + genome are documented stubs", async () => {
    assert.equal((await (await fetch(base + "/api/wearable")).json()).connected, false);
    assert.equal((await (await fetch(base + "/api/genome")).json()).parked, true);
  });
  it("logs a draw via POST and reads it back", async () => {
    const post = await fetch(base + "/api/bloodwork/draws", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: "2026-06-08", source: "Quest", markers: [{ key: "hdl", value: 55, ref_low: 40, ref_high: 60 }] }) });
    assert.equal(post.status, 201);
    const draws = await (await fetch(base + "/api/bloodwork/draws")).json();
    assert.equal(draws.length, 2); // seeded one + this one
  });
  it("adds then stops a med via the API (stays in history, never hard-deleted)", async () => {
    const add = await fetch(base + "/api/meds", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "med", name: "Lisinopril", dose: "10 mg", start_date: "2026-06-19" }) });
    assert.equal(add.status, 201);
    const id = (await add.json()).id;
    let meds = await (await fetch(base + "/api/meds")).json();
    assert.ok(meds.current.some((d: any) => d.name === "Lisinopril"));
    await fetch(base + "/api/meds/stop", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
    meds = await (await fetch(base + "/api/meds")).json();
    assert.ok(!meds.current.some((d: any) => d.name === "Lisinopril")); // no longer active
    assert.ok(meds.history.some((d: any) => d.name === "Lisinopril"));   // but kept in history
  });
  it("edits current + goal weight via the API; gap recomputes", async () => {
    await fetch(base + "/api/weight", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ value: 250 }) });
    await fetch(base + "/api/weight/goal", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ value: 150 }) });
    const goals = await (await fetch(base + "/api/goals")).json();
    const body = goals.find((g: any) => g.target.kind === "body");
    assert.ok(body); assert.equal(body.current, 250); assert.equal(body.target.target_value, 150); assert.equal(body.gap, 100);
  });
  it("exposes the panel catalog and a logged draw's flagged results", async () => {
    const panels = await (await fetch(base + "/api/bloodwork/panels")).json();
    assert.ok(Array.isArray(panels) && panels.length >= 20); // standard markers seeded
    const post = await fetch(base + "/api/bloodwork/draws", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ date: "2026-06-10", source: "Quest", markers: [{ key: "ldl", value: 160, ref_low: 0, ref_high: 100 }] }) });
    assert.equal(post.status, 201);
    const id = (await post.json()).id;
    const draw = await (await fetch(base + "/api/bloodwork/draw?id=" + id)).json();
    const ldl = draw.markers.find((m: any) => m.key === "ldl");
    assert.equal(ldl.flag, "high"); // 160 over the 100 ceiling
  });
});
