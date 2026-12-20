# PANTRY_SPEC.md — household food inventory

Authoritative spec for the pantry/inventory feature. Written 2026-08-08 from a
full design conversation with the owner. Sections marked **LOCKED** are decided;
do not re-litigate them. Follows the working agreement in `BUILD_SPEC.md` §0.

---

## 0. Purpose

Track the food actually in the house, keep it current with near-zero manual
upkeep, and wire it into the health dashboard so that:

- Walmart deliveries populate the inventory automatically (after approval).
- Eating food takes it back out of the inventory.
- Recipes can be suggested from what is genuinely on hand, filtered to the
  owner's calorie / sugar / fiber targets.
- Missing ingredients become a shopping list.
- Money thrown away is measured, not guessed.

The pantry is **household-level and shared**. Health data stays **per person**.

---

## 1. Locked decisions

| # | Decision | LOCKED |
|---|---|---|
| 1.1 | Two-tier tracking: **counted items** carry real quantities; **staples** carry only `have / low / out`. | ✅ |
| 1.2 | Grilled chicken tenders (and any pack-based protein) are tracked by **tender count**, not weight. Count is unknown at purchase and entered once when the pack is opened. | ✅ |
| 1.3 | Walmart orders arrive via **order-confirmation email → Hotmail → Pi**, and land on an **approval screen** with a checkbox per line. Unchecking a line means it did not arrive. | ✅ |
| 1.4 | Non-food items (paper towels, detergent, shampoo) are **filtered out at the approval screen** for now. Not inventoried. | ✅ |
| 1.5 | Items bought elsewhere (Dollar General, etc.) are added by **barcode scan** on the phone, falling back to manual entry. | ✅ |
| 1.6 | Prices: real from Walmart lines; **estimate is acceptable** for scanned/manual items. | ✅ |
| 1.7 | Auto-decrement is **explicit, not inferred**. Recipes decrement their own ingredients; ad-hoc meals require the user to pick the pantry items consumed. No guessing. | ✅ |
| 1.8 | Discards are **logged as waste** with a dollar value, with a running total and an **Excel export**. | ✅ |
| 1.9 | **No expiration tracking** in v1. Revisit later. | ✅ |
| 1.10 | Shopping list shows every suggested item **separately with a checkbox**; the user unchecks what they don't want. No auto-ordering — the owner enters items into Walmart himself. | ✅ |
| 1.11 | Recipes-from-pantry uses **Spoonacular** (`findByIngredients` + nutrition filters). Free API key, same pattern as the USDA key. | ✅ |
| 1.12 | Voice via **Siri Shortcuts** for three commands: count tenders, log a meal, mark something out. Plus a mic button on the page for free-form entry. | ✅ |
| 1.13 | The pantry is **multi-user from day one**: every item and every transaction carries a `person`. The wife's dashboard is built later and points at **this** Pi's pantry API rather than keeping its own copy. | ✅ |
| 1.14 | Pantry lives **behind its own API** on the Pi, not baked into page code, so a second install can call it remotely over Tailscale. | ✅ |

---

## 2. Data model

Five new tables. All quantities are stored in the item's own unit; there is no
global unit conversion.

### 2.1 `pantry_items`
One row per distinct food the household stocks. Identity, not quantity.

| column | type | notes |
|---|---|---|
| `id` | INTEGER PK | |
| `name` | TEXT | display name, e.g. "Chicken Tenders" |
| `brand` | TEXT | nullable |
| `barcode` | TEXT | nullable, UNIQUE when present |
| `tier` | TEXT | `counted` \| `staple` (§1.1) |
| `unit` | TEXT | `each`, `tender`, `lb`, `oz`, `serving`… |
| `location` | TEXT | `pantry` \| `fridge` \| `freezer` \| `other` |
| `category` | TEXT | protein, produce, dairy, grain, condiment, snack, other |
| `pack_based` | INTEGER | 1 = quantity unknown until the pack is opened (§1.2) |
| `staple_state` | TEXT | `have` \| `low` \| `out` — only meaningful when `tier='staple'` |
| `est_unit_cost` | REAL | last known or estimated cost per unit, drives waste + cost/meal |
| `kcal`,`protein_g`,`carbs_g`,`fat_g`,`fiber_g`,`sugar_g`,`sodium_mg` | REAL | per unit; sourced from Open Food Facts / USDA at scan time |
| `added_by` | TEXT | person |
| `created_at` | TEXT | |

### 2.2 `pantry_lots`
A purchase batch of a counted item. Lots are what actually hold quantity, so
cost is accurate per batch and a pack can be opened independently.

| column | type | notes |
|---|---|---|
| `id` | INTEGER PK | |
| `item_id` | INTEGER FK → pantry_items | |
| `qty` | REAL | remaining quantity in `pantry_items.unit` |
| `qty_initial` | REAL | as received/opened |
| `unit_cost` | REAL | actual (Walmart) or estimated |
| `opened` | INTEGER | 0 = sealed pack of unknown count, 1 = counted and in play |
| `source` | TEXT | `walmart` \| `scan` \| `manual` |
| `acquired_at` | TEXT | date |
| `added_by` | TEXT | person |

**Pack-based flow (§1.2):** a Walmart line for chicken tenders creates a lot with
`opened=0`, `qty=NULL`. On cook day the user says "this pack had eleven" — the lot
gets `opened=1`, `qty=11`, `qty_initial=11`, `unit='tender'`, and `unit_cost` is the
pack price divided by 11. From then on it decrements per tender.

### 2.3 `pantry_txn`
Every movement. Append-only; the inventory is the sum of its transactions.

| column | type | notes |
|---|---|---|
| `id` | INTEGER PK | |
| `lot_id` | INTEGER FK, nullable | null for staple state flips |
| `item_id` | INTEGER FK | |
| `kind` | TEXT | `acquire` \| `consume` \| `discard` \| `adjust` \| `open` |
| `qty` | REAL | signed; negative removes |
| `value` | REAL | dollars moved, for waste + cost-per-meal |
| `meal_event_id` | INTEGER | links a `consume` to the nutrition diary entry |
| `reason` | TEXT | free text; for `discard`, why |
| `person` | TEXT | who did it |
| `occurred_at` | TEXT | |

### 2.4 `pantry_pending_orders`
A parsed Walmart email awaiting approval (§1.3).

| column | type | notes |
|---|---|---|
| `id` | INTEGER PK | |
| `source` | TEXT | `walmart` |
| `order_ref` | TEXT | order number from the email |
| `ordered_at` | TEXT | |
| `status` | TEXT | `pending` \| `approved` \| `dismissed` |
| `raw` | TEXT | original parsed payload, kept for debugging |

### 2.5 `pantry_pending_lines`
One row per line on a pending order; the approval screen renders these.

| column | type | notes |
|---|---|---|
| `id` | INTEGER PK | |
| `order_id` | INTEGER FK | |
| `raw_name` | TEXT | as it appeared on the receipt |
| `qty` | REAL | |
| `unit_price` | REAL | |
| `matched_item_id` | INTEGER | nullable; resolved pantry item |
| `is_food` | INTEGER | 0 = filtered out per §1.4 |
| `accepted` | INTEGER | checkbox state, defaults 1 |

---

## 3. Behaviour

### 3.1 Quantity on hand
`onHand(item)` = sum of `qty` across its **opened** lots. Sealed pack-based lots
report as "1 unopened pack" and do not contribute a unit count.

### 3.2 Consumption
Two paths, both explicit (§1.7):

1. **Recipe cooked** → each recipe ingredient maps to a pantry item; the module
   decrements oldest-lot-first (FIFO) and writes one `consume` txn per item,
   all carrying the same `meal_event_id`.
2. **Ad-hoc meal logged** → the nutrition page offers a pantry picker. Nothing
   is decremented until the user picks. Skipping the picker is allowed and
   leaves the pantry untouched.

Staples are never auto-decremented. The user flips `have → low → out` manually.

### 3.3 Cost per meal
Sum of `value` on the `consume` transactions carrying that `meal_event_id`.
A meal with no pantry linkage has no cost, and says so rather than showing $0.

### 3.4 Waste
`discard` writes a negative-qty txn with `value = qty × unit_cost`. The waste
view totals by day/week/month/category and exports to `.xlsx` (§1.8).

### 3.5 Shopping list
Assembled from, each as its own checkbox line (§1.10):
- staples in `low` or `out`
- counted items at zero on hand that have been bought before
- missing ingredients from any recipe the user selects

Output is a read-only list; ordering happens by hand in Walmart.

---

## 4. Integrations

| Integration | Route | Key needed |
|---|---|---|
| Barcode → nutrition | existing `foods.lookupBarcode` (Open Food Facts) | none |
| Manual food search | existing `foods.searchFoods` (USDA) | existing `USDA_FDC_API_KEY` |
| Walmart orders | Pi-side IMAP poll of Hotmail → parse → pending order | Outlook app password |
| Recipes from pantry | Spoonacular `findByIngredients` + nutrition filters | `SPOONACULAR_API_KEY` |
| Voice | token-authed POST endpoints, called by Siri Shortcuts | shared secret |

---

## 5. Build sequence

1. Spec + decisions recorded (this file). ✅
2. Schema + `app/modules/pantry/index.ts` + tests. ← gating slice
3. `/api/pantry/*` routes.
4. Pantry page: inventory, scan, manual add, staples, discard, shopping list, approval screen.
5. Walmart email ingestion.
6. Spoonacular cook-from-pantry.
7. Siri Shortcut endpoints.
8. Pi auto-deploy watcher.

Each slice lands with a passing test before the next begins (BUILD_SPEC §0.1).

---

## 6. Deliberately out of scope for v1

- Expiration dates and use-by warnings (§1.9)
- Non-food household supplies (§1.4)
- Automatic Walmart cart population (§1.10)
- Unit conversion between lb / oz / servings
- The wife's install (built later; the API is ready for it — §1.13)
