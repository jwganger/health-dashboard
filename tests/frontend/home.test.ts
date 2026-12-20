// Home screen ("Daily Vitals", approved 2026-09-29). Guards the two rules the owner
// set: weight stays off the home screen (private page only) and smoking is not
// shown there. Also checks the page script still parses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";

const html = readFileSync("app/frontend/index.html", "utf8");
const script = html.match(/<script type="module">([\s\S]*)<\/script>/)![1];
const a = script.indexOf("function renderDashboard()");
const b = script.indexOf("async function renderPrivate()");
const home = script.slice(a, b);

test("page script parses", () => {
  const f = join(mkdtempSync(join(tmpdir(), "hd-")), "page.mjs");
  writeFileSync(f, script);
  execFileSync(process.execPath, ["--check", f]);
});

test("home screen has the four tiles", () => {
  for (const t of ["Calories left", "Steps", "Protein", "Sleep"]) assert.ok(home.includes(`'${t}'`), t);
  assert.ok(home.includes("Needs attention"));
});

test("home screen never shows smoking", () => {
  assert.doesNotMatch(home, /smok/i);
});

test("home screen never shows weight (only a link to the private page)", () => {
  assert.doesNotMatch(home, /\.headline/);      // coach headline carries weight
  assert.doesNotMatch(home, /DATA\.goals|isBody|weightStats/);
  assert.match(home, /weight\|lost/);            // coach lines with weight are filtered out
});
