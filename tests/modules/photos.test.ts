import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { addPhoto, listPhotos, getPhoto, deletePhoto, parseDataUrl } from "../../app/modules/photos/index.ts";

// A real 1x1 PNG so we exercise actual image bytes through the BLOB column.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const DATA_URL = "data:image/png;base64," + PNG.toString("base64");

let db: DB;
beforeEach(() => { db = openDb(":memory:"); });

describe("progress photos", () => {
  it("rejects non-image and malformed data URLs", () => {
    assert.equal(parseDataUrl("nope"), null);
    assert.equal(parseDataUrl("data:text/plain;base64,QQ=="), null);
  });

  it("enforces the size cap", () => {
    assert.throws(() => addPhoto(db, { name: "x", dataUrl: DATA_URL }, 4), /too large/);
  });

  it("stores, lists newest-first, and defaults a blank name", () => {
    addPhoto(db, { name: "  Day 1 ", taken_at: "2026-01-01", dataUrl: DATA_URL });
    addPhoto(db, { name: "", taken_at: "2026-06-20", dataUrl: DATA_URL });
    const list = listPhotos(db);
    assert.equal(list.length, 2);
    assert.equal(list[0].taken_at, "2026-06-20");
    assert.equal(list[0].name, "Photo 2026-06-20"); // blank -> dated default
    assert.equal(list[1].name, "Day 1");            // trimmed
    assert.equal("bytes" in list[0], false);        // metadata only, no blob leaked
  });

  it("returns the exact image bytes back, and deletes", () => {
    const id = addPhoto(db, { name: "p", taken_at: "2026-06-20", dataUrl: DATA_URL });
    const got = getPhoto(db, id)!;
    assert.equal(got.mime, "image/png");
    assert.equal(Buffer.from(got.bytes).equals(PNG), true);
    assert.equal(getPhoto(db, 9999), null);
    deletePhoto(db, id);
    assert.equal(listPhotos(db).length, 0);
  });
});
