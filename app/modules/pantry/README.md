# pantry — household food inventory

**Purpose.** Track the food actually in the house and keep it current with
near-zero manual upkeep, so the dashboard can suggest recipes from what's on
hand, build a shopping list, cost a meal, and measure what gets thrown away.

Authoritative spec: **`docs/PANTRY_SPEC.md`**. Decisions log: `docs/DECISIONS.md`
(2026-08-08 section). Do not re-litigate the LOCKED items in SPEC §1.

## Shape of the data (SPEC §2)

| table | holds |
|---|---|
| `pantry_items` | identity of a food the household stocks — name, unit, tier, location, nutrition per unit |
| `pantry_lots` | a purchase batch of a counted item; **quantity lives here**, so each batch keeps its own cost |
| `pantry_txn` | append-only movement log (`acquire`/`consume`/`discard`/`adjust`/`open`) |
| `pantry_pending_orders` / `pantry_pending_lines` | a parsed Walmart delivery awaiting approval |

Two tiers (SPEC §1.1):

- **counted** — meat, produce, packaged goods. Real quantities, FIFO decrement.
- **staple** — flour, oil, condiments. No quantity at all; just `have / low / out`,
  flipped by hand. Calling `consume` on a staple throws on purpose.

## The pack-based case (SPEC §1.2)

Chicken tenders are bought by weight and eaten by the tender, and the count isn't
knowable until the pack is cooked. So a pack-based item arrives as a **sealed lot**
(`opened=0`, `qty=NULL`) that reports as "1 unopened pack" and contributes no unit
count. On cook day:

```ts
openPack(db, lotId, 11);   // "this pack had eleven"
```

That sets `qty=11`, divides the pack price by 11 for a true per-tender cost, and
from then on `consume` decrements tenders.

## Decrement is explicit, never inferred (SPEC §1.7)

Nothing guesses what a meal ate. A recipe decrements its own ingredients; an
ad-hoc diary entry decrements only what the user picks. `consume` takes a
`mealEventId` so `mealCost()` can total the pantry value behind a meal.

## Multi-user (SPEC §1.13)

The pantry is household-shared; health data is per-person. Every item and
transaction carries a `person`. **The wife's install must NOT create its own
pantry** — it points at this Pi's `/api/pantry/*` over Tailscale, or the two
copies drift apart within a week. See `docs/WIFE_INSTALL.md`.

## Gating test

`tests/modules/pantry.test.ts` — must prove, at minimum:

1. acquire → `onHand` reflects it; consume decrements FIFO oldest-lot-first
2. consuming more than exists removes what's there and reports `shortBy`
3. a sealed pack reports as an unopened pack, not as units, until `openPack`
4. `openPack` divides the pack price into a correct per-unit cost
5. staples reject `consume` and respond to `setStapleState`
6. `discard` writes waste with a dollar value and `wasteSummary` totals it
7. `mealCost` sums only the transactions carrying that `meal_event_id`
8. approving an order skips unchecked and non-food lines
