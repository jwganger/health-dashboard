// Voice grammar for the pantry (PANTRY_SPEC §1.12). Parsing is pure and fixed —
// no LLM — so it can be pinned down exactly. The important property is that an
// unrecognized phrase moves NOTHING rather than guessing.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { openDb, type DB } from "../../app/shared/db.ts";
import { initPantry, upsertItem, acquire, onHand, itemView } from "../../app/modules/pantry/index.ts";
import { parseCommand, wordToNumber, matchItem, runCommand } from "../../app/modules/pantry/voice.ts";
import { listItems } from "../../app/modules/pantry/index.ts";

let db: DB;
beforeEach(() => { db = openDb(":memory:"); initPantry(db); });

const stockTenders = () => {
  const id = upsertItem(db, { name: "Tyson Chicken Tenders", tier: "counted", unit: "tender", location: "freezer", category: "protein", pack_based: true });
  const lot = acquire(db, { itemId: id, packCost: 13.20, source: "walmart" });
  return { id, lot };
};
const stockOil = () => upsertItem(db, { name: "Olive Oil", tier: "staple", unit: "bottle", category: "condiment" });

describe("number words", () => {
  it("reads digits and words, including the teens and compounds", () => {
    assert.equal(wordToNumber("11"), 11);
    assert.equal(wordToNumber("eleven"), 11);
    assert.equal(wordToNumber("twenty one"), 21);
    assert.equal(wordToNumber("twenty-one"), 21);
    assert.equal(wordToNumber("a"), 1);
    assert.equal(wordToNumber("couple"), 2);
    assert.equal(wordToNumber("banana"), null);
  });
});

describe("parsing the three commands", () => {
  it("hears a pack count several ways", () => {
    for (const phrase of ["this pack had eleven", "the pack has 11", "there were eleven in the pack", "pack of 11 tenders"]) {
      const c = parseCommand(phrase);
      assert.equal(c.kind, "open_pack", phrase);
      assert.equal((c as any).count, 11, phrase);
    }
  });

  it("hears eating", () => {
    const c = parseCommand("ate three tenders");
    assert.deepEqual(c, { kind: "consume", qty: 3, item: "tenders" });
    assert.deepEqual(parseCommand("I had four chicken tenders"), { kind: "consume", qty: 4, item: "chicken tenders" });
    assert.deepEqual(parseCommand("log 2 eggs"), { kind: "consume", qty: 2, item: "eggs" });
  });

  it("hears out and low, and tells them apart", () => {
    assert.deepEqual(parseCommand("we're out of olive oil"), { kind: "staple", state: "out", item: "olive oil" });
    assert.deepEqual(parseCommand("out of eggs"), { kind: "staple", state: "out", item: "eggs" });
    assert.deepEqual(parseCommand("getting low on flour"), { kind: "staple", state: "low", item: "flour" });
    assert.deepEqual(parseCommand("almost out of ketchup"), { kind: "staple", state: "low", item: "ketchup" });
  });

  it("strips speech filler off the item name", () => {
    assert.equal((parseCommand("we're out of olive oil please") as any).item, "olive oil");
  });

  it("returns unknown rather than guessing", () => {
    assert.equal(parseCommand("what's for dinner").kind, "unknown");
    assert.equal(parseCommand("").kind, "unknown");
    assert.equal(parseCommand("ate some tenders").kind, "unknown", "no number means no decrement");
  });
});

describe("matching what was said to what's in the pantry", () => {
  it("matches a spoken shorthand to the full product name", () => {
    stockTenders(); stockOil();
    const items = listItems(db);
    assert.equal(matchItem(items, "tenders")!.name, "Tyson Chicken Tenders");
    assert.equal(matchItem(items, "chicken tenders")!.name, "Tyson Chicken Tenders");
    assert.equal(matchItem(items, "olive oil")!.name, "Olive Oil");
  });

  it("returns nothing on a mishearing instead of picking the wrong food", () => {
    stockTenders();
    assert.equal(matchItem(listItems(db), "ice cream"), null);
  });
});

describe("running commands end to end", () => {
  it("counts a pack and reports the per-tender cost", () => {
    const { id } = stockTenders();
    const r = runCommand(db, "this pack had eleven");
    assert.equal(r.ok, true);
    assert.match(r.spoken, /11 tenders of Tyson Chicken Tenders/);
    assert.match(r.spoken, /1\.20 each/);
    assert.equal(onHand(db, id), 11);
  });

  it("logs eating and says what's left", () => {
    const { id } = stockTenders();
    runCommand(db, "this pack had eleven");
    const r = runCommand(db, "ate three tenders");
    assert.equal(r.ok, true);
    assert.match(r.spoken, /Logged 3 tenders of Tyson Chicken Tenders\. 8 left\./);
    assert.equal(onHand(db, id), 8);
  });

  it("refuses to decrement an unopened pack and says why", () => {
    stockTenders();
    const r = runCommand(db, "ate three tenders");
    assert.equal(r.ok, false);
    assert.match(r.spoken, /isn't open yet/);
  });

  it("marks a staple out and puts it on the list", () => {
    const id = stockOil();
    const r = runCommand(db, "we're out of olive oil");
    assert.equal(r.ok, true);
    assert.match(r.spoken, /Olive Oil is on the shopping list/);
    assert.equal(itemView(db, id)!.staple_state, "out");
  });

  it("redirects when a counted item is spoken of like a staple", () => {
    const { id } = stockTenders();
    runCommand(db, "this pack had ten");
    const r = runCommand(db, "we're out of tenders");
    assert.equal(r.ok, false);
    assert.match(r.spoken, /counted, not a staple/);
    assert.equal(onHand(db, id), 10, "nothing moved");
  });

  it("moves nothing when it doesn't understand", () => {
    const { id } = stockTenders();
    runCommand(db, "this pack had ten");
    const r = runCommand(db, "make me a sandwich");
    assert.equal(r.ok, false);
    assert.match(r.spoken, /didn't catch that/);
    assert.equal(onHand(db, id), 10);
  });

  it("says so when the food isn't in the pantry at all", () => {
    stockTenders();
    const r = runCommand(db, "ate two pork chops");
    assert.equal(r.ok, false);
    assert.match(r.spoken, /couldn't find/);
  });
});
