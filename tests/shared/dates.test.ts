// The 7pm rollover bug (2026-09-24). Every "today" was the UTC date, which flips
// at 7pm US Central — so evening meals landed on tomorrow's diary. These tests pin
// the household date down at the exact moments that used to go wrong.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { localDate, localHour, addDays } from "../../app/shared/dates.ts";

const CHI = "America/Chicago";

describe("the household date, not the server's", () => {
  it("8pm Central on Sept 23 is still Sept 23 (UTC already says the 24th)", () => {
    const eightPmCentral = new Date("2026-09-24T01:00:00Z"); // = 8:00pm CDT on the 23rd
    assert.equal(eightPmCentral.toISOString().slice(0, 10), "2026-09-24", "this is the old, wrong answer");
    assert.equal(localDate(eightPmCentral, CHI), "2026-09-23");
  });

  it("11:59pm Central is still the same day", () => {
    assert.equal(localDate(new Date("2026-09-24T04:59:00Z"), CHI), "2026-09-23");
  });

  it("rolls over at local midnight, not at 7pm", () => {
    assert.equal(localDate(new Date("2026-09-24T05:00:00Z"), CHI), "2026-09-24");
  });

  it("handles winter time too (6pm CST is when UTC flips)", () => {
    const sixThirtyPmCst = new Date("2026-12-15T00:30:00Z");
    assert.equal(localDate(sixThirtyPmCst, CHI), "2026-12-14");
  });

  it("tags a morning blood-pressure reading as morning, whatever the server clock says", () => {
    const eightAmCentral = new Date("2026-09-23T13:00:00Z");
    assert.equal(localHour(eightAmCentral, CHI), 8);
  });

  it("does calendar arithmetic without timezone drift", () => {
    assert.equal(addDays("2026-09-23", 1), "2026-09-24");
    assert.equal(addDays("2026-03-08", 1), "2026-03-09", "across the spring clock change");
    assert.equal(addDays("2026-11-01", 1), "2026-11-02", "across the fall clock change");
    assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  });
});
