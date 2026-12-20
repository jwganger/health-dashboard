// Voice commands for the pantry (PANTRY_SPEC §1.12).
//
// Three commands, chosen because they're the ones worth doing with your hands
// covered in raw chicken:
//   1. count a pack   "this pack had eleven"
//   2. log eating     "ate three tenders"
//   3. mark out/low   "we're out of olive oil"
//
// Parsing is a fixed grammar, not an LLM — it runs on the Pi, costs nothing,
// and is fully testable offline. `parseCommand` is pure; `runCommand` executes.
// Anything it doesn't understand comes back as `unknown` with a spoken reply
// that says so, rather than guessing and moving inventory the user didn't mean.
import { type DB } from "../../shared/db.ts";
import {
  listItems, openPack, consume, setStapleState, sealedLots,
  onHand, type ItemView, type StapleState,
} from "./index.ts";

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, a: 1, an: 1, couple: 2, "half": 0.5,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60 };

/** "eleven" → 11, "twenty one" → 21, "11" → 11. Returns null when it isn't a number. */
export function wordToNumber(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/-/g, " ");
  if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
  const parts = s.split(/\s+/);
  let total = 0, matched = false;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (TENS[p] != null) { total += TENS[p]; matched = true; continue; }
    if (ONES[p] != null) { total += ONES[p]; matched = true; continue; }
    if (p === "and") continue;
    return matched ? total : null;
  }
  return matched ? total : null;
}

// Built from the word lists rather than a loose `[a-z]+`, so "four chicken
// tenders" doesn't swallow "chicken" into the number. Longest-first so
// "seventeen" isn't matched as "seven".
const NUM_WORDS = [...Object.keys(TENS).map(t => `${t}(?:[ -](?:one|two|three|four|five|six|seven|eight|nine))?`),
                   ...Object.keys(ONES)].sort((a, b) => b.length - a.length).join("|");
const NUM = `((?:\\d+(?:\\.\\d+)?)|(?:${NUM_WORDS}))`;
// Words that follow the item name in speech and aren't part of it.
const TRAILING = /\b(please|thanks|thank you|for me|in the pack|in it|left|now|today|tonight)\b/gi;

export type Command =
  | { kind: "open_pack"; count: number; item: string | null }
  | { kind: "consume"; qty: number; item: string }
  | { kind: "staple"; state: StapleState; item: string }
  | { kind: "unknown"; text: string };

function cleanItem(s: string): string {
  return s.replace(TRAILING, "").replace(/[.?!,]+$/g, "").replace(/\s+/g, " ").trim();
}

export function parseCommand(text: string): Command {
  const t = (text ?? "").toLowerCase().trim();
  if (!t) return { kind: "unknown", text };

  // 1. Counting a pack — "this pack had eleven", "there were 11 in the pack".
  if (/\bpack\b/.test(t)) {
    const patterns = [
      new RegExp(`\\bpack\\s+(?:had|has|of|with|contained)\\s+${NUM}\\b`),
      new RegExp(`\\bthere\\s+(?:were|was|are)\\s+${NUM}\\b`),
      new RegExp(`${NUM}\\s+[a-z]+\\s+in\\s+(?:the|this|that)\\s+pack\\b`),
    ];
    for (const re of patterns) {
      const m = t.match(re);
      const count = m ? wordToNumber(m[1]) : null;
      if (count != null && count > 0) {
        const named = t.match(/\bpack\s+of\s+(?:\S+\s+)?([a-z ]+)$/);
        return { kind: "open_pack", count, item: named ? cleanItem(named[1]) : null };
      }
    }
  }

  // 2. Out / low — "we're out of olive oil", "getting low on flour".
  // "almost/nearly out of" is LOW, not out, so it has to be tested first.
  const nearlyM = t.match(/\b(?:almost|nearly|just about|running)\s+out of\s+(.+)$/);
  if (nearlyM) return { kind: "staple", state: "low", item: cleanItem(nearlyM[1]) };
  const outM = t.match(/\b(?:we(?:'re| are)?\s+)?(?:all\s+)?out of\s+(.+)$/);
  if (outM) return { kind: "staple", state: "out", item: cleanItem(outM[1]) };
  const lowM = t.match(/\b(?:we(?:'re| are)?\s+)?(?:getting\s+|running\s+|almost\s+)?low on\s+(.+)$/);
  if (lowM) return { kind: "staple", state: "low", item: cleanItem(lowM[1]) };
  const haveM = t.match(/\b(?:we\s+)?(?:have|got|restocked|bought)\s+(?:more\s+)?(.+)$/);

  // 3. Eating — "ate three tenders", "log 2 eggs", "I had four chicken tenders".
  const eatM = t.match(new RegExp(`\\b(?:ate|eat|had|log|logged|used|took)\\s+${NUM}\\s+(.+)$`));
  if (eatM) {
    const qty = wordToNumber(eatM[1]);
    const item = cleanItem(eatM[2]);
    if (qty != null && qty > 0 && item) return { kind: "consume", qty, item };
  }

  // "have more olive oil" is only a staple restock, and only if nothing above matched.
  if (haveM) {
    const item = cleanItem(haveM[1]);
    if (item) return { kind: "staple", state: "have", item };
  }
  return { kind: "unknown", text };
}

/* --------------------------------------------------------------- matching -- */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const singular = (w: string) => (w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);
const tokens = (s: string) => norm(s).split(" ").filter(Boolean).map(singular);

/**
 * Speech gives "tenders"; the pantry holds "Tyson Chicken Tenders". Match on
 * token overlap and require a real overlap, so a mishearing returns nothing
 * rather than decrementing the wrong food.
 */
export function matchItem(items: ItemView[], spoken: string): ItemView | null {
  const want = tokens(spoken);
  if (!want.length) return null;
  let best: ItemView | null = null, bestScore = 0;
  for (const it of items) {
    const have = tokens(it.name);
    const hits = want.filter(w => have.includes(w)).length;
    if (!hits) continue;
    // Prefer matching more of what was said, then the shorter (more specific) name.
    const score = hits / want.length + hits / have.length * 0.5;
    if (score > bestScore) { bestScore = score; best = it; }
  }
  return bestScore >= 0.5 ? best : null;
}

/* -------------------------------------------------------------- execution -- */

export interface VoiceResult {
  ok: boolean;
  /** Short sentence for Siri to read back. Confirms what actually happened. */
  spoken: string;
  command: Command;
  detail?: unknown;
}

export function runCommand(db: DB, text: string, person?: string): VoiceResult {
  const command = parseCommand(text);
  const items = listItems(db);

  if (command.kind === "open_pack") {
    const sealed = sealedLots(db);
    if (!sealed.length) return { ok: false, spoken: "There are no unopened packs to count.", command };
    // Named item if the command said one; otherwise the oldest sealed pack.
    let lot = sealed[0];
    if (command.item) {
      const target = matchItem(items, command.item);
      const named = target ? sealed.find(l => l.item_id === target.id) : undefined;
      if (command.item && !named) return { ok: false, spoken: `I don't have an unopened pack of ${command.item}.`, command };
      lot = named ?? lot;
    }
    const unitCost = openPack(db, lot.id, command.count, person);
    return {
      ok: true,
      spoken: `Got it — ${command.count} ${lot.unit}s of ${lot.name}, about ${unitCost.toFixed(2)} each.`,
      command, detail: { lotId: lot.id, unitCost },
    };
  }

  if (command.kind === "consume") {
    const item = matchItem(items, command.item);
    if (!item) return { ok: false, spoken: `I couldn't find ${command.item} in the pantry.`, command };
    if (item.tier === "staple") return { ok: false, spoken: `${item.name} is a staple, so I don't count it. Say "we're out of ${item.name}" when it runs out.`, command };
    if (item.on_hand <= 0 && item.unopened_packs > 0)
      return { ok: false, spoken: `The ${item.name} pack isn't open yet. Tell me how many were in it first.`, command };
    const res = consume(db, { itemId: item.id, qty: command.qty, person });
    const left = onHand(db, item.id);
    const short = res.shortBy > 0 ? ` That's all that was left.` : "";
    return {
      ok: true,
      spoken: `Logged ${res.removed} ${item.unit}${res.removed === 1 ? "" : "s"} of ${item.name}. ${left} left.${short}`,
      command, detail: res,
    };
  }

  if (command.kind === "staple") {
    const item = matchItem(items, command.item);
    if (!item) return { ok: false, spoken: `I couldn't find ${command.item} in the pantry.`, command };
    if (item.tier !== "staple")
      return { ok: false, spoken: `${item.name} is counted, not a staple. Say how many you used instead.`, command };
    setStapleState(db, item.id, command.state, person);
    const said = command.state === "out" ? "on the shopping list" : command.state === "low" ? "marked low" : "marked as stocked";
    return { ok: true, spoken: `${item.name} is ${said}.`, command, detail: { state: command.state } };
  }

  return {
    ok: false,
    command,
    spoken: `I didn't catch that. Try "ate three tenders", "this pack had eleven", or "we're out of olive oil".`,
  };
}
